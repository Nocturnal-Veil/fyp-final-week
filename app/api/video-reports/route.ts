import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { badRequest, routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'
import { MAX_VIDEO_REPORT_BYTES, VIDEO_REPORT_BUCKET } from '@/lib/videoReports'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const supportedMimeTypes = new Set(['video/webm', 'video/mp4', 'video/ogg', 'video/quicktime'])

type ReportRequest = {
  sessionId?: unknown
  recordingId?: unknown
  startedAt?: unknown
  endedAt?: unknown
  durationSeconds?: unknown
  mimeType?: unknown
  fileSize?: unknown
  message?: unknown
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser()
    const body = await request.json() as ReportRequest
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
    const recordingId = typeof body.recordingId === 'string' ? body.recordingId : ''
    const startedAt = typeof body.startedAt === 'string' ? body.startedAt : ''
    const endedAt = typeof body.endedAt === 'string' ? body.endedAt : ''
    const durationSeconds = body.durationSeconds
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.split(';', 1)[0].trim().toLowerCase() : ''
    const fileSize = body.fileSize
    const message = typeof body.message === 'string' ? body.message.trim() : ''

    if (!uuidPattern.test(sessionId) || !uuidPattern.test(recordingId)) return badRequest('The selected recording or interview session is invalid.')
    if (!startedAt || !endedAt || !Number.isFinite(Date.parse(startedAt)) || !Number.isFinite(Date.parse(endedAt)) || Date.parse(endedAt) < Date.parse(startedAt)) {
      return badRequest('The selected recording has invalid date information.')
    }
    if (!Number.isInteger(durationSeconds) || Number(durationSeconds) < 0) return badRequest('The selected recording has an invalid duration.')
    if (!Number.isInteger(fileSize) || Number(fileSize) <= 0 || Number(fileSize) > MAX_VIDEO_REPORT_BYTES) {
      return badRequest('The video must be 100 MB or smaller to report.')
    }
    if (!supportedMimeTypes.has(mimeType)) return badRequest('This video format cannot be reported. Use a WebM, MP4, Ogg, or QuickTime recording.')
    if (!message || message.length > 2000) return badRequest('Describe what you would like the admin to review (up to 2,000 characters).')

    const admin = createAdminClient()
    const { data: session, error: sessionError } = await admin.from('interview_sessions')
      .select('id').eq('id', sessionId).eq('user_id', user.id).maybeSingle()
    if (sessionError) throw sessionError
    if (!session) return NextResponse.json({ error: 'Interview session not found.' }, { status: 404 })

    const { data: existing, error: existingError } = await admin.from('interview_video_reports')
      .select('id, storage_path, status').eq('user_id', user.id).eq('recording_id', recordingId).maybeSingle()
    if (existingError) throw existingError
    if (existing?.status === 'submitted') return NextResponse.json({ error: 'This recording has already been reported.' }, { status: 409 })

    if (existing) {
      const { error: updateError } = await admin.from('interview_video_reports')
        .update({
          report_message: message,
          started_at: startedAt,
          ended_at: endedAt,
          duration_seconds: durationSeconds,
          mime_type: mimeType,
          file_size: fileSize,
        })
        .eq('id', existing.id)
        .eq('user_id', user.id)
      if (updateError) throw updateError
      const { data: upload, error: uploadError } = await admin.storage.from(VIDEO_REPORT_BUCKET)
        .createSignedUploadUrl(existing.storage_path, { upsert: true })
      if (uploadError) throw uploadError
      return NextResponse.json({ reportId: existing.id, path: existing.storage_path, token: upload.token, bucket: VIDEO_REPORT_BUCKET }, { status: 201 })
    }

    const extension = mimeType === 'video/quicktime' ? 'mov' : mimeType.split('/')[1]
    const storagePath = `${user.id}/${sessionId}/${recordingId}.${extension}`
    const { data: report, error: insertError } = await admin.from('interview_video_reports')
      .insert({
        user_id: user.id,
        session_id: sessionId,
        recording_id: recordingId,
        storage_path: storagePath,
        report_message: message,
        started_at: startedAt,
        ended_at: endedAt,
        duration_seconds: durationSeconds,
        mime_type: mimeType,
        file_size: fileSize,
      })
      .select('id')
      .single()
    if (insertError) throw insertError

    const { data: upload, error: uploadError } = await admin.storage.from(VIDEO_REPORT_BUCKET).createSignedUploadUrl(storagePath)
    if (uploadError) {
      const { error: cleanupError } = await admin.from('interview_video_reports').delete().eq('id', report.id)
      if (cleanupError) throw new Error(`Could not create an upload link (${uploadError.message}) or clean up the pending report (${cleanupError.message}).`)
      throw uploadError
    }

    return NextResponse.json({ reportId: report.id, path: storagePath, token: upload.token, bucket: VIDEO_REPORT_BUCKET }, { status: 201 })
  } catch (error) {
    return routeError(error)
  }
}
