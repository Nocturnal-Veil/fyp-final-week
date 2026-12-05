"use client"

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { listRecordedSessions, type RecordedSession } from '@/lib/recordedSessions'
import { MAX_VIDEO_REPORT_BYTES, VIDEO_REPORT_BUCKET } from '@/lib/videoReports'
import { createClient } from '@/utils/supabase/client'

type Session = { id: string; topic_id: string; document_id: string | null; source_bank: string | null; question_ids: string[]; topicName: string; status: string; overall_score: number | null; started_at: string; completed_at: string | null; questionCount: number; llm_status: string }
type Tab = 'practice' | 'recorded'
const scoreColor = (score: number) => score >= 80 ? '#2f7d32' : score >= 60 ? '#6192FC' : '#11358B'
const muted = 'rgba(17,53,139,0.55)'

export default function HistoryScreen() {
  const router = useRouter()
  const [sessions, setSessions] = useState<Session[]>([])
  const [savedRecordings, setRecordings] = useState<RecordedSession[]>([])
  // Browser storage is shared by every account on this device: show only videos of this user's sessions.
  const recordings = useMemo(() => {
    const ownSessionIds = new Set(sessions.map((session) => session.id))
    return savedRecordings.filter((recording) => ownSessionIds.has(recording.sessionId))
  }, [savedRecordings, sessions])
  const [message, setMessage] = useState('Loading your history…')
  const [recordingMessage, setRecordingMessage] = useState('')
  const [tab, setTab] = useState<Tab>('practice')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest')
  const [topicFilter, setTopicFilter] = useState('all')
  const [reportingRecording, setReportingRecording] = useState<RecordedSession | null>(null)
  const [reportText, setReportText] = useState('')
  const [reportError, setReportError] = useState('')
  const [reportBusy, setReportBusy] = useState(false)
  const [reportMessage, setReportMessage] = useState('')
  const [startingId, setStartingId] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const [response] = await Promise.all([fetch('/api/sessions')])
        const result = await response.json()
        if (response.ok) { setSessions(result.sessions ?? []); setMessage('') }
        else setMessage(result.error ?? 'Could not load history.')
      } catch { setMessage('Could not load history. Check your connection and try again.') }
    })()
  }, [])

  useEffect(() => {
    if (tab !== 'recorded') return
    let active = true
    void listRecordedSessions().then((items) => { if (active) { setRecordings(items); setRecordingMessage('') } }).catch((error: unknown) => {
      if (active) setRecordingMessage(error instanceof Error ? error.message : 'Could not read videos saved in this browser.')
    })
    return () => { active = false }
  }, [tab])

  const practiceAgain = async (session: Session) => {
    setMessage('')
    setStartingId(session.id)
    try {
      const response = await fetch('/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topicId: session.topic_id, bankSlug: session.source_bank ?? undefined, documentId: session.document_id ?? undefined, questionIds: session.question_ids }) })
      const result = await response.json()
      if (!response.ok) { setMessage(result.error ?? 'Could not start the interview.'); setStartingId(null); return }
      router.push(`/dashboard/interview-${session.document_id ? 'content' : 'curated'}?session=${result.session.id}`)
    } catch { setMessage('Could not start the interview. Check your connection and try again.'); setStartingId(null) }
  }

  const completed = sessions.filter((session) => session.status === 'completed')
  const average = completed.length ? Math.round(completed.reduce((total, session) => total + Number(session.overall_score ?? 0), 0) / completed.length) : 0
  const recordingTopics = [...new Set(recordings.map((item) => item.topicName).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const visibleRecordings = useMemo(() => recordings.filter((item) => {
    const localDate = new Date(item.startedAt)
    const date = `${localDate.getFullYear()}-${String(localDate.getMonth() + 1).padStart(2, '0')}-${String(localDate.getDate()).padStart(2, '0')}`
    return (!fromDate || date >= fromDate) && (!toDate || date <= toDate) && (topicFilter === 'all' || item.topicName === topicFilter)
  }).sort((a, b) => sort === 'newest' ? b.startedAt.localeCompare(a.startedAt) : a.startedAt.localeCompare(b.startedAt)), [recordings, fromDate, toDate, sort, topicFilter])

  const submitVideoReport = async () => {
    if (!reportingRecording) return
    const message = reportText.trim()
    if (!message || message.length > 2000) { setReportError('Describe what you would like the admin to review (up to 2,000 characters).'); return }
    if (reportingRecording.video.size > MAX_VIDEO_REPORT_BYTES) { setReportError('This video is larger than 100 MB and cannot be reported.'); return }
    setReportBusy(true); setReportError('')
    let reportId = ''
    try {
      const mimeType = reportingRecording.mimeType.split(';', 1)[0].trim().toLowerCase()
      const response = await fetch('/api/video-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: reportingRecording.sessionId,
          recordingId: reportingRecording.id,
          startedAt: reportingRecording.startedAt,
          endedAt: reportingRecording.endedAt,
          durationSeconds: reportingRecording.durationSeconds,
          mimeType,
          fileSize: reportingRecording.video.size,
          message,
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not start the video report.')
      reportId = result.reportId

      const supabase = createClient()
      const { error: uploadError } = await supabase.storage.from(VIDEO_REPORT_BUCKET)
        .uploadToSignedUrl(result.path, result.token, reportingRecording.video, { contentType: mimeType })
      if (uploadError) throw uploadError

      const submitResponse = await fetch(`/api/video-reports/${reportId}`, { method: 'PATCH' })
      const submitResult = await submitResponse.json()
      if (!submitResponse.ok) throw new Error(submitResult.error ?? 'The video uploaded but the report could not be submitted.')

      setReportingRecording(null)
      setReportText('')
      setReportMessage('Your video and interview report were sent to the admin.')
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Could not submit the video report.'
      if (reportId) {
        try {
          const cleanupResponse = await fetch(`/api/video-reports/${reportId}`, { method: 'DELETE' })
          if (!cleanupResponse.ok) {
            const cleanupResult = await cleanupResponse.json()
            throw new Error(`${reason} Cleanup failed: ${cleanupResult.error ?? 'the pending report could not be removed.'}`)
          }
        } catch (cleanupError) {
          setReportError(cleanupError instanceof Error ? cleanupError.message : reason)
          setReportBusy(false)
          return
        }
      }
      setReportError(reason)
    } finally { setReportBusy(false) }
  }

  return <div className="min-h-screen p-6 md:p-10" style={{ background: '#EFF0F4' }}>
    <div className="max-w-6xl mx-auto">
      <header className="mb-7"><h1 className="text-3xl font-extrabold" style={{ color: '#11358B' }}>Practice History</h1><p className="text-sm mt-2" style={{ color: muted }}>{completed.length} completed sessions · Average score: {average}%</p></header>
      <div className="flex gap-2 border-b mb-6" role="tablist" aria-label="History views">
        {([['practice', 'Practice sessions'], ['recorded', `Recorded sessions${recordings.length ? ` (${recordings.length})` : ''}`]] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="px-4 py-3 text-sm font-bold border-b-2" style={{ color: tab === id ? '#11358B' : muted, borderColor: tab === id ? '#6192FC' : 'transparent' }}>{label}</button>)}
      </div>

      {tab === 'practice' ? <>
        {message && <p className="text-sm mb-4" style={{ color: muted }}>{message}</p>}
        <div className="space-y-4">{completed.map((session) => {
          const score = session.overall_score === null ? null : Math.round(Number(session.overall_score))
          const color = score === null ? '#6192FC' : scoreColor(score)
          const started = new Date(session.started_at)
          return <article key={session.id} className="rounded-2xl bg-white p-5 md:p-6 shadow-sm flex flex-col md:flex-row md:items-center gap-5 transition-shadow hover:shadow-md" style={{ border: '1px solid rgba(17,53,139,0.08)', borderLeft: `5px solid ${color}` }}>
            <div className="w-16 h-16 shrink-0 rounded-full grid place-items-center" style={{ background: `conic-gradient(${color} ${(score ?? 0) * 3.6}deg, rgba(17,53,139,0.08) 0)` }} aria-label={score === null ? 'No score yet' : `Overall score ${score} out of 100`}>
              <div className="w-12 h-12 rounded-full bg-white grid place-items-center text-lg font-extrabold" style={{ color }}>{score ?? '—'}</div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold truncate" style={{ color: '#11358B' }}>{session.topicName}</h2>
                <span className="text-xs font-bold px-2.5 py-1 rounded-full" style={{ background: 'rgba(199,239,102,0.45)', color: '#11358B' }}>Completed</span>
                {session.llm_status === 'fallback' && <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ background: 'rgba(97,146,252,0.1)', color: '#6192FC' }}>AI feedback unavailable</span>}
              </div>
              <p className="text-sm mt-2 flex flex-wrap gap-x-4 gap-y-1" style={{ color: muted }}>
                <span>{started.toLocaleDateString(undefined, { dateStyle: 'medium' })} · {started.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
                <span>{session.questionCount} questions</span>
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => router.push(`/dashboard/feedback?session=${session.id}`)} className="px-4 py-2.5 rounded-xl text-sm font-bold bg-[#D7E6FF] transition-colors hover:bg-[#c2d8ff]" style={{ color: '#11358B' }}>View feedback</button>
              <button type="button" disabled={startingId !== null} onClick={() => void practiceAgain(session)} className="px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-60" style={{ background: '#C7EF66', color: '#11358B' }}>{startingId === session.id ? 'Starting…' : 'Practice again'}</button>
            </div>
          </article>
        })}</div>
        {!completed.length && !message && <p className="rounded-2xl bg-white p-6 text-sm" style={{ color: muted }}>Finish an interview to see it here.</p>}
      </> : <>
        <section className="rounded-2xl bg-white p-4 md:p-5 mb-5" aria-label="Filter recorded sessions">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs font-bold" style={{ color: '#11358B' }}>From date<input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} className="rounded-lg border px-3 py-2 text-sm font-normal" style={{ borderColor: 'rgba(17,53,139,0.18)', color: '#11358B' }} /></label>
            <label className="grid gap-1 text-xs font-bold" style={{ color: '#11358B' }}>To date<input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} className="rounded-lg border px-3 py-2 text-sm font-normal" style={{ borderColor: 'rgba(17,53,139,0.18)', color: '#11358B' }} /></label>
            <label className="grid gap-1 text-xs font-bold" style={{ color: '#11358B' }}>Order<select value={sort} onChange={(event) => setSort(event.target.value as 'newest' | 'oldest')} className="rounded-lg border bg-white px-3 py-2 text-sm font-normal" style={{ borderColor: 'rgba(17,53,139,0.18)', color: '#11358B' }}><option value="newest">Latest to earliest</option><option value="oldest">Earliest to latest</option></select></label>
            <label className="grid gap-1 text-xs font-bold" style={{ color: '#11358B' }}>Topic<select value={topicFilter} onChange={(event) => setTopicFilter(event.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm font-normal" style={{ borderColor: 'rgba(17,53,139,0.18)', color: '#11358B' }}><option value="all">All topics</option>{recordingTopics.map((topic) => <option key={topic} value={topic}>{topic}</option>)}</select></label>
            <button type="button" onClick={() => { setFromDate(''); setToDate(''); setSort('newest'); setTopicFilter('all') }} className="rounded-lg border px-3 py-2 text-sm font-bold" style={{ borderColor: 'rgba(17,53,139,0.18)', color: '#11358B' }}>Clear filters</button>
          </div>
          <p className="mt-3 text-xs" style={{ color: muted }}>Videos stay on this device unless you report one to an admin. {visibleRecordings.length} of {recordings.length} shown.</p>
        </section>
        {recordingMessage && <p className="mb-4 rounded-xl bg-white p-4 text-sm" style={{ color: '#b42318' }}>{recordingMessage}</p>}
        {reportMessage && <p role="status" className="mb-4 rounded-xl bg-white p-4 text-sm font-semibold" style={{ color: '#2f7d32' }}>{reportMessage}</p>}
        {visibleRecordings.length ? <div className="grid gap-5 xl:grid-cols-2">{visibleRecordings.map((item) => <RecordedVideoCard key={item.id} recording={item} onOpenReport={() => router.push(`/dashboard/feedback?session=${item.sessionId}`)} onReport={() => { setReportingRecording(item); setReportText(''); setReportError(''); setReportMessage('') }} />)}</div> : !recordingMessage && <div className="rounded-2xl bg-white p-8 text-center"><h2 className="font-bold" style={{ color: '#11358B' }}>No recorded videos match these filters</h2><p className="mt-2 text-sm" style={{ color: muted }}>Start an optional camera recording during an interview. Saved videos will appear here.</p></div>}
      </>}
    </div>
    {reportingRecording && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onClick={() => { if (!reportBusy) setReportingRecording(null) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="video-report-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <h2 id="video-report-title" className="text-xl font-bold" style={{ color: '#11358B' }}>Report video to admin</h2>
        <p className="mt-2 text-sm" style={{ color: muted }}>Tell the admin what to review. Submitting uploads this video and shares the full interview report and transcript with admins.</p>
        <label className="mt-4 block text-sm font-semibold" style={{ color: '#11358B' }}>What should the admin review?
          <textarea autoFocus required maxLength={2000} rows={4} value={reportText} onChange={(event) => setReportText(event.target.value)} className="mt-2 w-full resize-y rounded-xl border p-3 text-sm font-normal outline-none" style={{ borderColor: 'rgba(17,53,139,0.2)' }} />
        </label>
        <p className="mt-1 text-right text-xs" style={{ color: muted }}>{reportText.length}/2000</p>
        {reportError && <p role="alert" className="mt-2 text-sm" style={{ color: '#b42318' }}>{reportError}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" disabled={reportBusy} onClick={() => setReportingRecording(null)} className="rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-50" style={{ borderColor: 'rgba(17,53,139,0.18)', color: '#11358B' }}>Cancel</button>
          <button type="button" disabled={reportBusy || !reportText.trim()} onClick={() => void submitVideoReport()} className="rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50" style={{ background: '#C7EF66', color: '#11358B' }}>{reportBusy ? 'Submitting…' : 'Submit report'}</button>
        </div>
      </section>
    </div>}
  </div>
}

function RecordedVideoCard({ recording, onOpenReport, onReport }: { recording: RecordedSession; onOpenReport: () => void; onReport: () => void }) {
  const [url, setUrl] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    const objectUrl = URL.createObjectURL(recording.video)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [recording.video])
  const filename = `${recording.topicName.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'interview'}-${new Date(recording.startedAt).toISOString().slice(0, 10)}.webm`
  return <article className="overflow-hidden rounded-2xl bg-white shadow-sm"><div className="relative aspect-video bg-slate-900">{url && <video src={url} controls preload="metadata" playsInline className="h-full w-full object-contain" aria-label={`${recording.topicName} interview video`} />}
    <div className="absolute right-3 top-3">
      <button type="button" aria-label="More video actions" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-xl font-bold shadow" style={{ color: '#11358B' }}>⋮</button>
      {menuOpen && <div role="menu" className="absolute right-0 mt-2 w-40 overflow-hidden rounded-xl bg-white py-1 shadow-lg">
        <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onReport() }} className="w-full px-4 py-2 text-left text-sm font-semibold hover:bg-slate-100" style={{ color: '#11358B' }}>Report to admin</button>
      </div>}
    </div>
  </div><div className="p-5"><div className="flex justify-between gap-3"><div><h2 className="font-bold" style={{ color: '#11358B' }}>{recording.topicName} interview</h2><p className="mt-1 text-sm" style={{ color: muted }}>{new Date(recording.startedAt).toLocaleString()}</p><p className="mt-1 text-xs" style={{ color: muted }}>Duration {Math.floor(recording.durationSeconds / 60)}:{String(recording.durationSeconds % 60).padStart(2, '0')}</p></div><span className="h-fit rounded-full px-3 py-1 text-xs font-bold" style={{ background: 'rgba(199,239,102,0.35)', color: '#11358B' }}>Saved video</span></div><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={onOpenReport} className="rounded-xl px-4 py-2 text-sm font-bold" style={{ background: '#C7EF66', color: '#11358B' }}>Open interview report</button>{url && <a href={url} download={filename} className="rounded-xl border px-4 py-2 text-sm font-bold" style={{ borderColor: 'rgba(17,53,139,0.18)', color: '#11358B' }}>Download video</a>}</div></div></article>
}
