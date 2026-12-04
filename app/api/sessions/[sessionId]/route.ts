import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'

type Context = { params: Promise<{ sessionId: string }> }

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const user = await requireUser()
    const { sessionId } = await params
    const admin = createAdminClient()
    const { data: session, error: sessionError } = await admin
      .from('interview_sessions')
      .select('id, topic_id, document_id, source_bank, question_ids, status, overall_score, llm_status, started_at, completed_at')
      .eq('id', sessionId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (sessionError) throw sessionError
    if (!session) return NextResponse.json({ error: 'Session not found.' }, { status: 404 })

    const [{ data: topic, error: topicError }, { data: questions, error: questionsError }, { data: answers, error: answersError }] = await Promise.all([
      admin.from('topics').select('id, name').eq('id', session.topic_id).single(),
      admin.from('interview_session_questions')
        .select('id, prompt, category, difficulty, parent_question_id, concepts')
        .eq('session_id', session.id).in('id', session.question_ids),
      admin.from('session_answers').select('question_id, answer_text, answer_source, voice_metadata, correctness_score, semantic_score, overall_score, matched_concepts, missing_concepts, strengths, feedback, evaluation_status, verdict, recovered_score, is_skipped').eq('session_id', session.id),
    ])
    if (topicError) throw topicError
    if (questionsError) throw questionsError
    if (answersError) throw answersError

    const questionsById = new Map((questions ?? []).map((question) => [question.id, question]))
    // question_ids order is the interview order: follow-ups are appended at the end
    // (migration 018), so the question being answered is never displaced.
    const orderedQuestions = session.question_ids.flatMap((id: string) => {
      const question = questionsById.get(id)
      return question ? [question] : []
    })

    return NextResponse.json({
      session: {
        ...session,
        topic,
        questions: orderedQuestions,
        answers: answers ?? [],
      },
    })
  } catch (error) {
    return routeError(error)
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    const user = await requireUser()
    const { sessionId } = await params
    const admin = createAdminClient()
    const { data: reports, error: reportsError } = await admin.from('interview_video_reports')
      .select('storage_path').eq('session_id', sessionId).eq('user_id', user.id)
    if (reportsError) throw reportsError
    const reportPaths = (reports ?? []).map((report) => report.storage_path)
    if (reportPaths.length) {
      const { error: storageError } = await admin.storage.from('interview-video-reports').remove(reportPaths)
      if (storageError) throw storageError
    }
    const { error } = await admin
      .from('interview_sessions')
      .delete()
      .eq('id', sessionId)
      .eq('user_id', user.id)
    if (error) throw error
    return NextResponse.json({ deleted: true })
  } catch (error) {
    return routeError(error)
  }
}
