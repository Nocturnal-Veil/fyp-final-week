"use client"

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

type Session = { id: string; topic_id: string; topicName: string; categories: string[]; status: string; overall_score: number | null; started_at: string; completed_at: string | null; questionCount: number }
const navy = '#11358B'
const blue = '#6192FC'
const lime = '#C7EF66'
const muted = 'rgba(17,53,139,0.58)'
const axis = 'rgba(17,53,139,0.8)'

export default function ProgressStatsScreen() {
  const [sessions, setSessions] = useState<Session[]>([])
  const [message, setMessage] = useState('Loading your practice stats…')
  const [dateRange, setDateRange] = useState<'7' | '30' | '90' | 'all'>('all')
  const [subject, setSubject] = useState('')
  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch('/api/sessions')
        const result = await response.json()
        if (!response.ok) setMessage(result.error ?? 'Could not load progress stats.')
        else { setSessions(result.sessions ?? []); setMessage('') }
      } catch { setMessage('Could not load progress stats. Check your connection and try again.') }
    })()
  }, [])

  const completed = useMemo(() => sessions.filter((session) => session.status === 'completed' && session.overall_score != null).sort((a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime()), [sessions])
  const subjects = useMemo(() => [...new Set(completed.map((session) => session.topicName).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [completed])
  useEffect(() => {
    if (subject && !subjects.includes(subject)) setSubject('')
  }, [completed, subject, subjects])
  const filteredCompleted = useMemo(() => {
    const cutoff = dateRange === 'all' ? null : Date.now() - Number(dateRange) * 24 * 60 * 60 * 1000
    return completed.filter((session) => (!subject || session.topicName === subject) &&
      (cutoff === null || new Date(session.started_at).getTime() >= cutoff))
  }, [completed, dateRange, subject])
  const chartSessions = filteredCompleted.slice(-7)
  const averages = filteredCompleted.length ? Math.round(filteredCompleted.reduce((sum, session) => sum + Number(session.overall_score), 0) / filteredCompleted.length) : 0
  const latestScore = filteredCompleted.length ? `${Math.round(Number(filteredCompleted[filteredCompleted.length - 1].overall_score))}%` : '—'

  return <div className="min-h-screen p-6 md:p-10" style={{ background: '#EFF0F4' }}>
    <div className="max-w-6xl mx-auto">
      <header className="mb-8"><p className="text-xs font-bold uppercase tracking-widest" style={{ color: blue }}>Your practice</p><h1 className="text-3xl md:text-4xl font-extrabold mt-2" style={{ color: navy }}>Progress stats</h1><p className="mt-2" style={{ color: muted }}>Track your completed practice sessions and scores over time.</p></header>
      {message && <p className="text-sm mb-5" style={{ color: muted }}>{message}</p>}
      <div className="grid sm:grid-cols-3 gap-4 mb-6">
        <Stat label="Completed sessions" value={String(filteredCompleted.length)} bg={navy} fg="white" />
        <Stat label="Average score" value={filteredCompleted.length ? `${averages}%` : '—'} bg={blue} fg="white" />
        <Stat label="Latest score" value={latestScore} bg={lime} fg={navy} />
      </div>
      <section className="rounded-3xl bg-white p-6 md:p-8 shadow-sm mb-6">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div><h2 className="text-xl font-bold" style={{ color: navy }}>Scores by practice date</h2><p className="text-sm mt-1" style={{ color: muted }}>Showing {chartSessions.length} of {filteredCompleted.length} completed sessions for the selected filters.</p></div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold" style={{ color: muted }}>Date range
              <select aria-label="Filter progress by date range" value={dateRange} onChange={(event) => setDateRange(event.target.value as typeof dateRange)} className="ml-2 rounded-xl border bg-white px-3 py-2 text-sm" style={{ borderColor: 'rgba(17,53,139,0.16)', color: navy }}>
                <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="all">All time</option>
              </select>
            </label>
            <label className="text-xs font-semibold" style={{ color: muted }}>Field
              <select aria-label="Filter progress by field" value={subject} onChange={(event) => setSubject(event.target.value)} className="ml-2 rounded-xl border bg-white px-3 py-2 text-sm" style={{ borderColor: 'rgba(17,53,139,0.16)', color: navy }}>
                <option value="">All</option>{subjects.map((name) => <option value={name} key={name}>{name}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: muted }}><i className="w-3 h-3 rounded-sm" style={{ background: blue }} /> Score out of 100</div>
          </div>
        </div>
        {chartSessions.length ? <div className="overflow-x-auto"><div className="min-w-[600px]">
          <div className="h-64 flex border-b relative" style={{ borderColor: 'rgba(17,53,139,0.12)' }}>
            <div className="relative w-10 shrink-0" aria-hidden="true">
              {[100, 75, 50, 25, 0].map((value) => <span key={value} className="absolute left-0 right-2 text-right text-xs font-semibold" style={{ top: `${100 - value}%`, transform: value === 100 ? 'translateY(0)' : value === 0 ? 'translateY(-100%)' : 'translateY(-50%)', color: axis }}>{value}</span>)}
            </div>
            <div className="relative flex flex-1 items-end justify-center gap-6 px-3 rounded-t-xl" style={{ backgroundColor: 'rgba(97,146,252,0.1)', backgroundImage: 'linear-gradient(to bottom, transparent 24%, rgba(17,53,139,0.12) 25%, transparent 25%, transparent 49%, rgba(17,53,139,0.12) 50%, transparent 50%, transparent 74%, rgba(17,53,139,0.12) 75%, transparent 75%)' }}>
            {chartSessions.map((session) => {
              const score = Math.max(0, Math.min(100, Number(session.overall_score)))
              return <div key={session.id} tabIndex={0} aria-describedby={`session-tooltip-${session.id}`} className="h-full flex flex-col justify-end items-center flex-1 min-w-8 max-w-[120px] group relative focus:outline-none">
                <div id={`session-tooltip-${session.id}`} role="tooltip" className="pointer-events-none absolute z-10 left-1/2 top-1 w-56 -translate-x-1/2 rounded-xl p-3 text-left text-xs opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" style={{ background: navy, color: 'white' }}>
                  <p className="font-bold">{session.topicName}</p><p className="mt-1 font-semibold">Topics tested in the interview:</p>
                  <p className="mt-1 leading-relaxed">{session.categories.join(', ')}</p>
                  <p className="mt-2" style={{ color: 'rgba(255,255,255,0.75)' }}>{score}% · {new Date(session.started_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
                </div>
                <span className="text-xs font-bold mb-1" style={{ color: navy }}>{score}</span><div className="w-full max-w-14 rounded-t-lg transition-opacity group-hover:opacity-80" style={{ height: `${score}%`, minHeight: '3px', background: blue }} />
              </div>
            })}
            </div>
          </div>
          <div className="flex justify-center gap-6 px-3 pt-2 ml-10">{chartSessions.map((session) => <div key={session.id} className="flex-1 min-w-8 max-w-[120px] text-center text-xs font-semibold" style={{ color: axis }}><p>{new Date(session.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p><p className="font-normal">{new Date(session.started_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</p></div>)}</div>
        </div></div> : !message && <div className="rounded-2xl p-8 text-center" style={{ background: '#EFF0F4' }}><p className="font-bold" style={{ color: navy }}>{completed.length ? 'No completed sessions match these filters.' : 'Your score chart will appear after your first completed interview.'}</p>{!completed.length && <Link href="/dashboard/interview-curated" className="inline-block mt-4 rounded-xl px-4 py-2 text-sm font-bold" style={{ background: lime, color: navy }}>Start practicing</Link>}</div>}
      </section>
    </div>
  </div>
}

function Stat({ label, value, bg, fg }: { label: string; value: string; bg: string; fg: string }) {
  return <div className="rounded-2xl p-5 shadow-sm" style={{ background: bg, color: fg }}><p className="text-sm font-semibold">{label}</p><p className="text-3xl font-extrabold mt-1">{value}</p></div>
}
