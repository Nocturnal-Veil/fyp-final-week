import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/api-auth'
import { routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'

export async function GET() {
  try {
    await requireAdmin()
    const admin = createAdminClient()
    const { data: reports, error: reportsError } = await admin.from('interview_video_reports')
      .select('id, user_id, session_id, report_message, started_at, duration_seconds, created_at')
      .eq('status', 'submitted')
      .order('created_at', { ascending: false })
    if (reportsError) throw reportsError

    const userIds = [...new Set((reports ?? []).map((report) => report.user_id))]
    const sessionIds = [...new Set((reports ?? []).map((report) => report.session_id))]
    const [{ data: profiles, error: profilesError }, { data: sessions, error: sessionsError }] = await Promise.all([
      userIds.length ? admin.from('profiles').select('id, full_name').in('id', userIds) : { data: [], error: null },
      sessionIds.length ? admin.from('interview_sessions').select('id, topic_id').in('id', sessionIds) : { data: [], error: null },
    ])
    if (profilesError) throw profilesError
    if (sessionsError) throw sessionsError

    const topicIds = [...new Set((sessions ?? []).map((session) => session.topic_id))]
    const { data: topics, error: topicsError } = topicIds.length
      ? await admin.from('topics').select('id, name').in('id', topicIds)
      : { data: [], error: null }
    if (topicsError) throw topicsError

    const profileNames = new Map((profiles ?? []).map((profile) => [profile.id, profile.full_name]))
    const sessionTopics = new Map((sessions ?? []).map((session) => [session.id, session.topic_id]))
    const topicNames = new Map((topics ?? []).map((topic) => [topic.id, topic.name]))

    return NextResponse.json({
      reports: (reports ?? []).map((report) => {
        const name = profileNames.get(report.user_id)?.trim()
        return {
          ...report,
          userName: name || `Candidate ${report.user_id.slice(0, 8)}`,
          topicName: topicNames.get(sessionTopics.get(report.session_id) ?? '') ?? 'Interview',
        }
      }),
    })
  } catch (error) {
    return routeError(error)
  }
}
