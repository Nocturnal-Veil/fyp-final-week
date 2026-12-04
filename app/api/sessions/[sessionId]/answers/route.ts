import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { badRequest, routeError } from '@/lib/route-response'
import { scoreCorrectness } from '@/lib/scoring'
import { createAdminClient } from '@/lib/supabase-admin'
import { tryCompleteSession } from '@/lib/completeSession'

type Context = { params: Promise<{ sessionId: string }> }

// Saves an answer with its instant rubric score. The browser then calls
// /answers/[questionId]/evaluate, which runs the LLM evaluation and any follow-up.
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const user = await requireUser()
    const { sessionId } = await params
    const { questionId, answerText, answerSource, voiceMetadata, skip } = await request.json() as {
      questionId?: string
      answerText?: string
      answerSource?: 'written' | 'voice'
      voiceMetadata?: unknown
      skip?: boolean
    }
    const answer = skip ? '' : answerText?.trim()
    if (skip !== undefined && typeof skip !== 'boolean') return badRequest('The skip value is invalid.')
    if (!questionId || (!skip && !answer)) return badRequest('Write an answer before submitting.')
    if (answerSource && answerSource !== 'written' && answerSource !== 'voice') return badRequest('The answer source is invalid.')
    if (voiceMetadata !== undefined && (!voiceMetadata || typeof voiceMetadata !== 'object' || Array.isArray(voiceMetadata))) {
      return badRequest('Voice metadata is invalid.')
    }

    const admin = createAdminClient()
    const { data: session, error: sessionError } = await admin
      .from('interview_sessions')
      .select('id, user_id, question_ids, status')
      .eq('id', sessionId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (sessionError) throw sessionError
    if (!session) return NextResponse.json({ error: 'Session not found.' }, { status: 404 })
    if (session.status !== 'in_progress') return badRequest('This session is already complete.')
    if (!session.question_ids.includes(questionId)) return badRequest('This question is not part of the session.')

    const { data: question, error: questionError } = await admin
      .from('interview_session_questions')
      .select('id, session_id, source_bank, topic_id, document_id, difficulty, parent_question_id, prompt, concepts, reference_answer, counterquestion_text, followup_expected_concepts, max_counterquestions')
      .eq('id', questionId)
      .eq('session_id', session.id)
      .single()
    if (questionError) throw questionError

    const correctness = scoreCorrectness(answer ?? '', question.concepts, question.reference_answer, question.prompt)
    const { error: answerError } = await admin.from('session_answers').insert({
      session_id: session.id,
      question_id: questionId,
      answer_text: skip ? '[Skipped by candidate]' : answer,
      answer_source: skip ? 'written' : answerSource ?? 'written',
      voice_metadata: !skip && answerSource === 'voice' ? voiceMetadata ?? {} : {},
      correctness_score: skip ? 0 : correctness.score,
      overall_score: skip ? 0 : null,
      semantic_score: null,
      evaluation_status: skip ? 'completed' : 'pending',
      evaluation_version: skip ? 'skip-v1' : 'rubric-v1',
      is_skipped: Boolean(skip),
      matched_concepts: skip ? [] : correctness.matched,
      missing_concepts: correctness.missing,
      feedback: skip
        ? 'Question skipped. Score: 0.'
        : correctness.missing.length
        ? `Correctness is based on your rubric coverage. Review: ${correctness.missing.join(', ')}.`
        : 'You covered every required rubric concept.',
    })
    if (answerError) {
      if (answerError.code === '23505') return badRequest('You have already submitted an answer to this question.')
      throw answerError
    }

    const completion = skip ? await tryCompleteSession(admin, session.id) : undefined
    return NextResponse.json({ saved: true, skipped: Boolean(skip), correctness, followUpAdded: false, ...completion })
  } catch (error) {
    return routeError(error)
  }
}
