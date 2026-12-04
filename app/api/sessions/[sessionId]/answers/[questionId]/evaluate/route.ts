import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { tryCompleteSession } from '@/lib/completeSession'
import { evaluateAnswer } from '@/lib/evaluateAnswer'
import { routeError } from '@/lib/route-response'
import { scoreCorrectness, scoreFromPoints } from '@/lib/scoring'
import { createAdminClient } from '@/lib/supabase-admin'
import { MAX_FOLLOW_UPS, easierDifficulty } from '@/lib/verification'
import { insertFollowUpForParent, selectFollowUp } from '@/lib/followUps'

type Context = { params: Promise<{ sessionId: string; questionId: string }> }

// Evaluates one saved answer, adds a verification follow-up when it is weak,
// then completes the session if nothing is left to answer or evaluate.
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const user = await requireUser()
    const { sessionId, questionId } = await params
    // Optional Whisper transcript of a voice answer, recorded in the background by the browser.
    const body = await request.json().catch(() => null) as { transcript?: unknown } | null
    const transcript = typeof body?.transcript === 'string' ? body.transcript.trim().slice(0, 8000) : ''
    const admin = createAdminClient()
    const { data: session, error: sessionError } = await admin
      .from('interview_sessions')
      .select('id, question_ids')
      .eq('id', sessionId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (sessionError) throw sessionError
    if (!session) return NextResponse.json({ error: 'Session not found.' }, { status: 404 })

    const { data: answer, error: answerError } = await admin
      .from('session_answers')
      .select('id, answer_text, missing_concepts, evaluation_status, voice_metadata')
      .eq('session_id', session.id)
      .eq('question_id', questionId)
      .maybeSingle()
    if (answerError) throw answerError
    if (!answer) return NextResponse.json({ error: 'Answer not found.' }, { status: 404 })

    let followUpAdded = false
    // Only the request that flips the answer out of 'pending' evaluates it, so retries never double-evaluate.
    if (answer.evaluation_status === 'pending') {
      const { data: question, error: questionError } = await admin
        .from('interview_session_questions')
        .select('id, session_id, source_bank, topic_id, document_id, difficulty, prompt, reference_answer, concepts, parent_question_id, evaluation_criteria, counterquestion_text, followup_expected_concepts, max_counterquestions')
        .eq('id', questionId)
        .eq('session_id', session.id)
        .single()
      if (questionError) throw questionError

      const { count: followUpCount, error: countError } = await admin
        .from('interview_session_questions')
        .select('id', { count: 'exact', head: true })
        .eq('session_id', session.id)
        .not('parent_question_id', 'is', null)
      if (countError) throw countError

      const parentCap = Math.max(0, Number(question.max_counterquestions ?? 1))
      const { count: parentFollowUpCount, error: parentCountError } = await admin
        .from('interview_session_questions')
        .select('id', { count: 'exact', head: true })
        .eq('session_id', session.id)
        .eq('parent_question_id', question.id)
      if (parentCountError) throw parentCountError

      // Eligibility is controlled by the session and per-question caps. The score
      // threshold and targeted missing-concept match decide whether to add one.
      const canFollowUp = !question.parent_question_id &&
        (followUpCount ?? 0) < MAX_FOLLOW_UPS && (parentFollowUpCount ?? 0) < parentCap
      const easier = easierDifficulty(question.difficulty)

      // Quotes and keywords may come from either the typed/browser text or the Whisper transcript.
      const scoredText = transcript ? `${answer.answer_text}\n${transcript}` : answer.answer_text
      let update: Record<string, unknown>
      let followUp = null
      try {
        const evaluation = await evaluateAnswer({
          prompt: question.prompt,
          difficulty: question.difficulty,
          referenceAnswer: question.reference_answer,
          concepts: question.concepts,
          evaluationCriteria: question.evaluation_criteria,
          answer: answer.answer_text,
          ...(transcript ? { spokenAnswer: transcript } : {}),
        }, canFollowUp, easier)
        // The evaluator handles paraphrases; saved keywords and exact references retain full credit.
        const rubric = scoreFromPoints(question.concepts, evaluation.points, scoredText, question.reference_answer, question.prompt)
        const overall = rubric.score
        update = {
          correctness_score: overall,
          semantic_score: null,
          overall_score: overall,
          matched_concepts: rubric.matched,
          missing_concepts: rubric.missing,
          strengths: evaluation.strengths,
          feedback: evaluation.feedback,
          evaluation_version: `openrouter:${evaluation.model}`,
          evaluation_status: 'completed',
        }
        if (canFollowUp) followUp = selectFollowUp(question, rubric.missing, overall, evaluation.followUp)
      } catch (error) {
        console.error('[evaluate] LLM evaluation failed; using correctness-only fallback', error)
        const fallback = scoreCorrectness(scoredText, question.concepts, question.reference_answer, question.prompt)
        update = {
          correctness_score: fallback.score,
          overall_score: fallback.score,
          matched_concepts: fallback.matched,
          missing_concepts: fallback.missing,
          feedback: 'Correctness is ready. AI semantic feedback is temporarily unavailable.',
          evaluation_version: 'rubric-v1-fallback',
          evaluation_status: 'fallback',
        }
        if (canFollowUp) followUp = selectFollowUp(question, fallback.missing, fallback.score)
      }

      if (transcript) {
        const metadata = answer.voice_metadata && typeof answer.voice_metadata === 'object' ? answer.voice_metadata : {}
        update.voice_metadata = { ...metadata, whisperTranscript: transcript }
      }

      const { data: claimed, error: updateError } = await admin
        .from('session_answers')
        .update(update)
        .eq('id', answer.id)
        .eq('evaluation_status', 'pending')
        .select('id')
      if (updateError) throw updateError

      if (followUp && claimed.length) {
        followUpAdded = await insertFollowUpForParent(admin, session, question, followUp)
      }
    }

    const completion = await tryCompleteSession(admin, session.id)
    return NextResponse.json({ followUpAdded, ...completion })
  } catch (error) {
    return routeError(error)
  }
}
