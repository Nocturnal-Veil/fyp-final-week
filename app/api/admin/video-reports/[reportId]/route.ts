import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/api-auth'
import { routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'
import { VIDEO_REPORT_BUCKET } from '@/lib/videoReports'

type Context = { params: Promise<{ reportId: string }> }

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    await requireAdmin()
    const { reportId } = await params
    const admin = createAdminClient()
    const { data: report, error: reportError } = await admin.from('interview_video_reports')
      .select('id, user_id, session_id, report_message, started_at, ended_at, duration_seconds, mime_type, created_at, storage_path')
      .eq('id', reportId).eq('status', 'submitted').maybeSingle()
    if (reportError) throw reportError
    if (!report) return NextResponse.json({ error: 'Video report not found.' }, { status: 404 })

    const { data: session, error: sessionError } = await admin.from('interview_sessions')
      .select('id, topic_id, question_ids, status, overall_score, llm_status, started_at, completed_at')
      .eq('id', report.session_id).eq('user_id', report.user_id).maybeSingle()
    if (sessionError) throw sessionError
    if (!session) return NextResponse.json({ error: 'The interview for this video report no longer exists.' }, { status: 404 })

    const [{ data: topic, error: topicError }, { data: questions, error: questionsError }, { data: answers, error: answersError }, { data: profile, error: profileError }, { data: signedVideo, error: videoError }, { data: authUser, error: authUserError }] = await Promise.all([
      admin.from('topics').select('id, name').eq('id', session.topic_id).single(),
      admin.from('interview_session_questions')
        .select('id, prompt, category, difficulty, parent_question_id')
        .eq('session_id', session.id).in('id', session.question_ids),
      admin.from('session_answers')
        .select('question_id, answer_text, answer_source, overall_score, correctness_score, matched_concepts, missing_concepts, strengths, feedback, verdict, recovered_score, is_skipped')
        .eq('session_id', session.id),
      admin.from('profiles').select('id, full_name').eq('id', report.user_id).maybeSingle(),
      admin.storage.from(VIDEO_REPORT_BUCKET).createSignedUrl(report.storage_path, 3600),
      admin.auth.admin.getUserById(report.user_id),
    ])
    if (topicError) throw topicError
    if (questionsError) throw questionsError
    if (answersError) throw answersError
    if (profileError) throw profileError
    if (videoError) throw videoError
    if (authUserError) throw authUserError

    const questionsById = new Map((questions ?? []).map((question) => [question.id, question]))
    const questionsInSession = session.question_ids.flatMap((id: string) => {
      const question = questionsById.get(id)
      return question ? [question] : []
    })
    const orderedQuestions: typeof questionsInSession = []
    const orderedIds = new Set<string>()
    for (const question of questionsInSession) {
      if (question.parent_question_id || orderedIds.has(question.id)) continue
      orderedQuestions.push(question)
      orderedIds.add(question.id)
      for (const followUp of questionsInSession) {
        if (followUp.parent_question_id === question.id && !orderedIds.has(followUp.id)) {
          orderedQuestions.push(followUp)
          orderedIds.add(followUp.id)
        }
      }
    }
    for (const question of questionsInSession) {
      if (!orderedIds.has(question.id)) orderedQuestions.push(question)
    }

    return NextResponse.json({
      report: {
        id: report.id,
        message: report.report_message,
        createdAt: report.created_at,
        startedAt: report.started_at,
        endedAt: report.ended_at,
        durationSeconds: report.duration_seconds,
        mimeType: report.mime_type,
        userName: profile?.full_name?.trim() || `Candidate ${report.user_id.slice(0, 8)}`,
        userEmail: authUser.user.email ?? '',
        session: {
          ...session,
          topic,
          questions: orderedQuestions,
          answers: answers ?? [],
        },
        videoUrl: signedVideo.signedUrl,
      },
    })
  } catch (error) {
    return routeError(error)
  }
}
