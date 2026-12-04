"use client"

import { useCallback, useEffect, useState } from 'react'
import { AdminPage, Notice, cardStyle, colors, formatDate } from '@/screens/AdminUi'

type ReportSummary = {
  id: string
  userName: string
  session_id: string
  report_message: string
  started_at: string
  duration_seconds: number
  created_at: string
  topicName: string
}
type TranscriptQuestion = { id: string; prompt: string; category: string | null; difficulty: string; parent_question_id: string | null }
type TranscriptAnswer = {
  question_id: string
  answer_text: string
  answer_source: string
  overall_score: number | null
  correctness_score: number | null
  matched_concepts: string[] | null
  missing_concepts: string[] | null
  strengths: string[] | null
  feedback: string | null
  verdict: string | null
  recovered_score: number | null
  is_skipped: boolean
}
type ReportDetail = {
  id: string
  message: string
  createdAt: string
  startedAt: string
  durationSeconds: number
  userName: string
  userEmail: string
  videoUrl: string
  session: {
    status: string
    overall_score: number | null
    llm_status: string
    started_at: string
    completed_at: string | null
    topic: { name: string }
    questions: TranscriptQuestion[]
    answers: TranscriptAnswer[]
  }
}

export default function AdminVideoReports() {
  const [reports, setReports] = useState<ReportSummary[] | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [detail, setDetail] = useState<ReportDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [error, setError] = useState('')

  const loadReports = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/video-reports')
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not load video reports.')
      setReports(result.reports)
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load video reports.')
    }
  }, [])

  useEffect(() => { void loadReports() }, [loadReports])

  const openReport = async (id: string) => {
    if (selectedId === id) { setSelectedId(''); setDetail(null); return }
    setSelectedId(id); setDetail(null); setLoadingDetail(true); setError('')
    try {
      const response = await fetch(`/api/admin/video-reports/${id}`)
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Could not load this video report.')
      setDetail(result.report)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this video report.')
    } finally { setLoadingDetail(false) }
  }

  return <AdminPage title="Video reports" subtitle="Review videos and interview transcripts that candidates chose to send to admins.">
    <Notice message={error} />
    {!reports && !error && <Notice tone="muted" message="Loading video reports…" />}
    {reports?.length === 0 && <div className="rounded-2xl p-6 text-sm" style={cardStyle}><p style={{ color: colors.muted }}>There are no submitted video reports.</p></div>}
    {reports?.map((report) => <article key={report.id} className="mb-4 overflow-hidden rounded-2xl" style={cardStyle}>
      <button type="button" aria-expanded={selectedId === report.id} onClick={() => void openReport(report.id)} className="flex w-full flex-wrap items-center justify-between gap-4 p-5 text-left">
        <div><p className="font-bold" style={{ color: colors.navy }}>{report.userName} · {report.topicName}</p><p className="mt-1 text-sm" style={{ color: colors.muted }}>{formatDate(report.created_at)} · Recording {Math.floor(report.duration_seconds / 60)}:{String(report.duration_seconds % 60).padStart(2, '0')}</p><p className="mt-2 text-sm" style={{ color: colors.navy }}>{report.report_message}</p></div>
        <span className="rounded-xl px-4 py-2 text-sm font-bold" style={{ background: colors.lime, color: colors.navy }}>{selectedId === report.id ? 'Hide report' : 'Review video'}</span>
      </button>
      {selectedId === report.id && <div className="border-t p-5 md:p-7" style={{ borderColor: 'rgba(17,53,139,0.1)' }}>
        {loadingDetail && <Notice tone="muted" message="Loading video and interview report…" />}
        {detail && <ReportDetailView report={detail} />}
      </div>}
    </article>)}
  </AdminPage>
}

function ReportDetailView({ report }: { report: ReportDetail }) {
  const answers = new Map(report.session.answers.map((answer) => [answer.question_id, answer]))
  const categories = [...new Map(report.session.questions
    .filter((question) => !question.parent_question_id)
    .map((question) => question.category?.trim())
    .filter((category): category is string => Boolean(category))
    .map((category) => [category.toLocaleLowerCase(), category])).values()]
  const originalQuestions = report.session.questions.filter((question) => !question.parent_question_id)
  return <div className="space-y-6">
    <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
      <div className="overflow-hidden rounded-xl bg-slate-950">
        <video src={report.videoUrl} controls preload="metadata" playsInline className="aspect-video w-full" aria-label={`${report.session.topic.name} reported interview recording`} />
      </div>
      <section className="rounded-xl p-5" style={{ background: colors.cloud }}>
        <h2 className="text-lg font-bold" style={{ color: colors.navy }}>Interview report</h2>
        <p className="mt-2 text-sm" style={{ color: colors.muted }}>{report.userName}{report.userEmail ? ` · ${report.userEmail}` : ''} · {report.session.topic.name}</p>
        <p className="mt-1 text-sm" style={{ color: colors.muted }}>Started {new Date(report.session.started_at).toLocaleString()} · {report.session.status}</p>
        <p className="mt-3 text-2xl font-extrabold" style={{ color: colors.navy }}>{report.session.overall_score == null ? 'Score unavailable' : `${Math.round(report.session.overall_score)}%`}</p>
        <p className="mt-1 text-xs" style={{ color: colors.muted }}>Video recorded {new Date(report.startedAt).toLocaleString()} · Report submitted {new Date(report.createdAt).toLocaleString()}</p>
        <p className="mt-3 text-sm" style={{ color: colors.navy }}><strong>Topics tested:</strong> {categories.length ? categories.join(', ') : report.session.topic.name}</p>
        <div className="mt-4 rounded-xl bg-white p-4">
          <p className="text-xs font-bold uppercase" style={{ color: colors.muted }}>Candidate’s report</p>
          <p className="mt-2 whitespace-pre-wrap text-sm" style={{ color: colors.navy }}>{report.message}</p>
        </div>
      </section>
    </div>
    <details className="group">
      <summary className="mb-4 flex cursor-pointer list-none items-center justify-between rounded-xl p-4 text-lg font-bold" style={{ background: colors.cloud, color: colors.navy }}>
        <span>Full interview transcript · {report.session.questions.length} question{report.session.questions.length === 1 ? '' : 's'}, {report.session.answers.length} answered</span>
        <span aria-hidden="true" className="transition-transform group-open:rotate-180">▾</span>
      </summary>
      {report.session.questions.length === 0 && <p className="rounded-xl p-5 text-sm" style={{ background: colors.cloud, color: colors.muted }}>No transcript is stored for this interview. Its questions were not saved with the session, and the candidate submitted no answers.</p>}
      <div className="space-y-3">
        {report.session.questions.map((question) => {
          const answer = answers.get(question.id)
          const score = answer?.recovered_score ?? answer?.overall_score
          const questionNumber = originalQuestions.findIndex((item) => item.id === (question.parent_question_id ?? question.id)) + 1
          return <article key={question.id} className="rounded-xl p-5" style={{ background: colors.cloud }}>
            <p className="text-xs font-bold uppercase" style={{ color: colors.blue }}>{question.parent_question_id ? `Follow-up to question ${questionNumber}` : `Question ${questionNumber}`} · {question.category || question.difficulty}</p>
            <h3 className="mt-2 font-bold" style={{ color: colors.navy }}>{question.prompt}</h3>
            <p className="mt-4 text-xs font-bold uppercase" style={{ color: colors.muted }}>Candidate response{score != null ? ` · ${Math.round(Number(score))}%` : ''}{answer ? ` · ${answer.answer_source === 'voice' ? 'Transcribed voice' : 'Written'}` : ''}</p>
            <p className="mt-2 whitespace-pre-wrap rounded-xl bg-white p-4 text-sm" style={{ color: colors.navy }}>{answer?.is_skipped ? 'Skipped by candidate.' : answer?.answer_text || 'No response recorded.'}</p>
            {answer?.matched_concepts?.length ? <p className="mt-3 text-sm" style={{ color: '#2f7d32' }}><strong>Covered:</strong> {answer.matched_concepts.join(', ')}</p> : null}
            {answer?.missing_concepts?.length ? <p className="mt-2 text-sm" style={{ color: '#b42318' }}><strong>Needs work:</strong> {answer.missing_concepts.join(', ')}</p> : null}
            {answer?.strengths?.length ? <p className="mt-2 text-sm" style={{ color: colors.navy }}><strong>Strengths:</strong> {answer.strengths.join(', ')}</p> : null}
            {answer?.feedback && <p className="mt-3 text-sm" style={{ color: colors.navy }}><strong>Feedback:</strong> {answer.feedback}</p>}
          </article>
        })}
      </div>
    </details>
  </div>
}
