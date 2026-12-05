"use client"

import Link from 'next/link'
import { useEffect, useState } from 'react'
import Dialog from './Dialog'

type Session = { id: string; topicName: string; document_id: string | null; status: string; overall_score: number | null; started_at: string; questionCount: number; answeredCount?: number }
const navy = '#11358B'
const muted = 'rgba(17,53,139,0.55)'
const resumeHref = (session: Session) => `/dashboard/interview-${session.document_id ? 'content' : 'curated'}?session=${session.id}`
const when = (iso: string) => { const date = new Date(iso); return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` }
function daysAgo(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`
}

export default function HomeScreen({ username = 'there' }: { username?: string }) {
  const [sessions, setSessions] = useState<Session[]>([])
  const [message, setMessage] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    void (async () => {
      const response = await fetch('/api/sessions')
      const result = await response.json()
      if (response.ok) { setSessions(result.sessions ?? []); setLoaded(true) }
      else setMessage(result.error ?? 'Could not load your sessions.')
    })()
  }, [])

  const removeSession = async (sessionId: string) => {
    setDeleting(true)
    try {
      const response = await fetch(`/api/sessions/${sessionId}`, { method: 'DELETE' })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) { setMessage(result.error ?? 'Could not delete the session.'); return }
      setSessions((current) => current.filter((session) => session.id !== sessionId))
    } catch {
      setMessage('Could not reach the server. Check your connection and try again.')
    } finally {
      setDeleting(false)
      setConfirmId(null)
    }
  }
  const confirmSession = sessions.find((session) => session.id === confirmId)

  const completed = sessions.filter((session) => session.status === 'completed')
  const resumable = sessions.filter((session) => session.status !== 'completed')
  const [current, ...otherOpen] = resumable
  const average = completed.length ? Math.round(completed.reduce((sum, session) => sum + Number(session.overall_score ?? 0), 0) / completed.length) : null

  return <div className="min-h-screen p-8 md:p-12" style={{ background: '#EFF0F4' }}>
    <div className="max-w-5xl mx-auto">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div><p className="text-sm font-semibold uppercase tracking-widest" style={{ color: '#6192FC' }}>Practice studio</p><h1 className="text-4xl font-extrabold mt-2" style={{ color: navy }}>Welcome {username}</h1><p className="text-base mt-2" style={{ color: muted }}>{current ? 'Pick up where you left off, or start something new.' : 'Choose how you want to prepare today.'}</p></div>
        {completed.length > 0 && <Link href="/dashboard/progress" className="flex gap-2 rounded-2xl bg-white p-2 shadow-sm transition-shadow hover:shadow-md" aria-label="Open progress stats">
          <Chip label="Completed" value={String(completed.length)} bg={navy} fg="white" />
          <Chip label="Average" value={`${average}%`} bg="#6192FC" fg="white" />
          <Chip label="Last practiced" value={daysAgo(sessions[0].started_at)} bg="#C7EF66" fg={navy} />
        </Link>}
      </div>


      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Link href="/dashboard/interview-curated" className="rounded-3xl p-6 min-h-64 flex flex-col transition-transform hover:-translate-y-1" style={{ background: '#11358B', boxShadow: '0 8px 28px rgba(17,53,139,0.16)' }}><div className="w-11 h-11 rounded-2xl flex items-center justify-center mb-6 text-xl" style={{ background: '#6192FC', color: 'white' }}>✦</div><h2 className="text-xl font-bold" style={{ color: '#EFF0F4' }}>Curated Practice</h2><p className="text-sm mt-3 flex-1" style={{ color: 'rgba(239,240,244,0.72)' }}>Pick a question bank, choose the difficulty and number of questions, then answer and get scored feedback.</p><span className="w-full text-center mt-7 py-3 rounded-xl font-bold text-sm" style={{ background: '#C7EF66', color: '#11358B' }}>Choose a question bank</span></Link>
        <Link href="/dashboard/content" className="rounded-3xl p-6 min-h-64 flex flex-col transition-transform hover:-translate-y-1" style={{ background: '#11358B', boxShadow: '0 8px 28px rgba(17,53,139,0.16)' }}><div className="w-11 h-11 rounded-2xl flex items-center justify-center mb-6 text-xl" style={{ background: '#6192FC', color: 'white' }}>✦</div><h2 className="text-xl font-bold" style={{ color: '#EFF0F4' }}>Your Content Interview</h2><p className="text-sm mt-3 flex-1" style={{ color: 'rgba(239,240,244,0.72)' }}>Upload your own notes,study materials or documents and practice questions generated from them.</p><span className="w-full text-center mt-7 py-3 rounded-xl font-bold text-sm" style={{ background: '#C7EF66', color: '#11358B' }}>Upload materials</span></Link>
      </div>
      {current && <section className="rounded-3xl p-6 md:p-8 mt-6 flex flex-col md:flex-row md:items-center gap-6" style={{ background: 'linear-gradient(135deg, #11358B 0%, #1d4bb8 100%)', boxShadow: '0 12px 32px rgba(17,53,139,0.22)' }}>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest" style={{ color: '#C7EF66' }}>Continue where you left off</p>
          <h2 className="text-2xl font-extrabold mt-2 truncate" style={{ color: '#EFF0F4' }}>{current.topicName}</h2>
          <p className="text-sm mt-1" style={{ color: 'rgba(239,240,244,0.7)' }}>Started {when(current.started_at)}</p>
          <Progress session={current} dark />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link href={resumeHref(current)} className="px-6 py-3 rounded-xl font-bold text-sm" style={{ background: '#C7EF66', color: navy }}>Resume interview →</Link>
          <TrashButton onClick={() => setConfirmId(current.id)} dark />
        </div>
      </section>}
      {message && <p className="mt-8 text-sm" style={{ color: '#b42318' }}>{message}</p>}

      {loaded && !sessions.length && <section className="mt-8 rounded-3xl bg-white p-8 text-center shadow-sm" style={{ border: '2px dashed rgba(97,146,252,0.4)' }}>
        <h2 className="text-xl font-extrabold" style={{ color: navy }}>Start your first mock interview</h2>
        <p className="text-sm mt-2 max-w-md mx-auto" style={{ color: muted }}>Answer a few questions, get an instant score and AI feedback on every answer. It takes about 10 minutes.</p>
        <Link href="/dashboard/interview-curated" className="inline-block mt-5 px-6 py-3 rounded-xl font-bold text-sm" style={{ background: '#C7EF66', color: navy }}>Start practicing</Link>
      </section>}

      {otherOpen.length > 0 && <section className="mt-8">
        <h2 className="text-lg font-extrabold mb-4" style={{ color: navy }}>Other unfinished sessions</h2>
        <div className="space-y-3">{(showAll ? otherOpen : otherOpen.slice(0, 2)).map((session) => <div key={session.id} className="rounded-2xl bg-white px-6 py-5 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4" style={{ borderLeft: '5px solid #6192FC' }}>
          <div className="flex-1 min-w-0">
            <p className="font-bold truncate" style={{ color: navy }}>{session.topicName}</p>
            <p className="text-xs mt-0.5" style={{ color: muted }}>Started {when(session.started_at)}</p>
            <Progress session={session} />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link href={resumeHref(session)} className="px-5 py-2.5 rounded-xl font-bold text-sm" style={{ background: '#C7EF66', color: navy }}>Resume</Link>
            <TrashButton onClick={() => setConfirmId(session.id)} />
          </div>
        </div>)}</div>
        {otherOpen.length > 2 && <button type="button" onClick={() => setShowAll((value) => !value)} className="mt-3 text-sm font-bold" style={{ color: '#6192FC' }}>{showAll ? 'Show fewer' : `Show ${otherOpen.length - 2} older unfinished session${otherOpen.length - 2 === 1 ? '' : 's'}`}</button>}
      </section>}
    </div>
    {confirmSession && (
      <Dialog title="Delete session?" onClose={deleting ? undefined : () => setConfirmId(null)}>
        <p className="text-sm break-words" style={{ color: 'rgba(239,240,244,0.75)' }}>Your unfinished &ldquo;{confirmSession.topicName}&rdquo; session will be deleted and your answers so far will be lost. This cannot be undone.</p>
        <div className="flex justify-end gap-3 mt-6">
          <button type="button" autoFocus disabled={deleting} onClick={() => setConfirmId(null)} className="px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50" style={{ background: 'rgba(239,240,244,0.12)', color: '#EFF0F4' }}>Cancel</button>
          <button type="button" disabled={deleting} onClick={() => void removeSession(confirmSession.id)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-70" style={{ background: '#ff6b5e', color: 'white' }}>
            {deleting && <span className="w-4 h-4 rounded-full border-2 animate-spin" style={{ borderColor: 'white', borderTopColor: 'transparent' }} aria-hidden="true" />}
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </Dialog>
    )}
  </div>
}

function Chip({ label, value, bg, fg }: { label: string; value: string; bg: string; fg: string }) {
  return <div className="rounded-xl px-4 py-2" style={{ background: bg, color: fg }}><p className="text-[11px] font-semibold uppercase tracking-wide">{label}</p><p className="text-lg font-extrabold">{value}</p></div>
}

function Progress({ session, dark = false }: { session: Session; dark?: boolean }) {
  const answered = Math.min(session.answeredCount ?? 0, session.questionCount)
  const percent = session.questionCount ? (answered / session.questionCount) * 100 : 0
  return <div className="mt-3 max-w-xl">
    <div className="h-2 rounded-full overflow-hidden" style={{ background: dark ? 'rgba(239,240,244,0.18)' : 'rgba(17,53,139,0.08)' }} role="progressbar" aria-valuemin={0} aria-valuemax={session.questionCount} aria-valuenow={answered} aria-label="Questions answered">
      <div className="h-full rounded-full" style={{ width: `${percent}%`, background: dark ? '#C7EF66' : '#6192FC' }} />
    </div>
    <p className="text-xs mt-1.5 font-semibold" style={{ color: dark ? 'rgba(239,240,244,0.75)' : muted }}>{answered} of {session.questionCount} answered</p>
  </div>
}

function TrashButton({ onClick, dark = false }: { onClick: () => void; dark?: boolean }) {
  return <button type="button" onClick={onClick} aria-label="Delete session" title="Delete session" className="w-10 h-10 shrink-0 flex items-center justify-center rounded-xl" style={{ color: dark ? '#ff9b91' : '#b42318', background: dark ? 'rgba(255,155,145,0.14)' : 'rgba(180,35,24,0.08)' }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg></button>
}
