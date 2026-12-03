import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { badRequest, routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'
import { VIDEO_REPORT_BUCKET } from '@/lib/videoReports'

type Context = { params: Promise<{ reportId: string }> }

export async function PATCH(_request: NextRequest, { params }: Context) {
  try {
    const user = await requireUser()
    const { reportId } = await params
    const admin = createAdminClient()
    const { data: report, error: reportError } = await admin.from('interview_video_reports')
      .select('id, storage_path, file_size, status').eq('id', reportId).eq('user_id', user.id).maybeSingle()
    if (reportError) throw reportError
    if (!report) return NextResponse.json({ error: 'Video report not found.' }, { status: 404 })
    if (report.status === 'submitted') return NextResponse.json({ submitted: true })

    const { data: storedVideo, error: storageError } = await admin.storage.from(VIDEO_REPORT_BUCKET).info(report.storage_path)
    if (storageError) return badRequest('The video upload was not found. Please try reporting the video again.')
    if (storedVideo.size !== Number(report.file_size)) return badRequest('The uploaded video size does not match the selected recording.')

    const { error: updateError } = await admin.from('interview_video_reports')
      .update({ status: 'submitted' }).eq('id', report.id).eq('user_id', user.id)
    if (updateError) throw updateError
    return NextResponse.json({ submitted: true })
  } catch (error) {
    return routeError(error)
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    const user = await requireUser()
    const { reportId } = await params
    const admin = createAdminClient()
    const { data: report, error: reportError } = await admin.from('interview_video_reports')
      .select('id, storage_path').eq('id', reportId).eq('user_id', user.id).maybeSingle()
    if (reportError) throw reportError
    if (!report) return NextResponse.json({ deleted: true })

    const { error: storageError } = await admin.storage.from(VIDEO_REPORT_BUCKET).remove([report.storage_path])
    if (storageError) throw storageError
    const { error: deleteError } = await admin.from('interview_video_reports').delete()
      .eq('id', report.id).eq('user_id', user.id)
    if (deleteError) throw deleteError
    return NextResponse.json({ deleted: true })
  } catch (error) {
    return routeError(error)
  }
}
