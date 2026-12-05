"use client"

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { parseConcepts } from '@/lib/scoring'
import { categoryCoverageStatus } from '@/lib/categoryCoverage'

type Verdict = 'knows_concept' | 'gap_confirmed' | 'unsupported' | 'not_verified'
type Answer = {
  question_id: string
  answer_text: string
  answer_source: 'written' | 'voice'
  correctness_score: number | null
  semantic_score: number | null
  overall_score: number | null
  matched_concepts: string[] | null
  missing_concepts: string[] | null
  strengths: string[] | null
  feedback: string | null
  verdict: Verdict | null
  recovered_score: number | null
  is_skipped?: boolean
}
type Question = { id: string; prompt: string; category: string | null; difficulty: string; parent_question_id: string | null; concepts: unknown }
type Session = {
  id: string
  status: string
  overall_score: number | null
  llm_status: string
  started_at: string
  completed_at: string | null
  topic: { name: string }
  questions: Question[]
  answers: Answer[]
}
type Area = { name: string; status: 'covered' | 'needs-work' | 'partial'; question: string }
type CategoryArea = { name: string; status: Area['status'] }

const colors = { navy: '#11358B', blue: '#6192FC', lime: '#C7EF66', green: '#2f7d32', red: '#c2413b', muted: 'rgba(17,53,139,0.58)', background: '#EFF0F4' }
const verdicts: Record<Verdict, { label: string; detail: string; background: string; color: string }> = {
  knows_concept: { label: 'Verified: knows the concept', detail: 'Your follow-up answer showed you understand this; you had trouble expressing it the first time.', background: 'rgba(199,239,102,0.32)', color: colors.navy },
  gap_confirmed: { label: 'Knowledge gap confirmed', detail: 'The follow-up answer also missed this concept. Review the feedback and tips below.', background: '#fee4e2', color: '#b42318' },
  unsupported: { label: 'Unsupported answer', detail: 'The answer missed the key concepts. Try answering the prompt directly and supporting it with a concrete detail.', background: '#fff4e5', color: '#9a5b00' },
  not_verified: { label: 'Not verified', detail: 'The answer was weak, and the follow-up limit for this interview had been reached.', background: 'rgba(17,53,139,0.06)', color: colors.navy },
}

const unique = (values: (string | null | undefined)[]) => [...new Set(values.map((item) => item?.trim()).filter((item): item is string => Boolean(item))) ]
const isEvaluatorUnavailableMessage = (value: string | null | undefined) =>
  Boolean(value && /correctness is ready\. ai semantic feedback is temporarily unavailable\./i.test(value.trim()))

function specificAdvice(primary: Answer | undefined, missing: string[]) {
  const feedback = primary?.feedback?.trim()
  if (feedback && !isEvaluatorUnavailableMessage(feedback)) return feedback
  return missing.length
    ? `Practice explaining ${missing.slice(0, 3).join(', ')} in your own words, then connect each concept to the question.`
    : 'State the main idea first, then support it with the relevant steps or a concrete example.'
}

function CoverageChart({ areas }: { areas: CategoryArea[] }) {
  const covered = areas.filter((area) => area.status === 'covered').length
  const partial = areas.filter((area) => area.status === 'partial').length
  const needsWork = areas.length - covered - partial
  const total = Math.max(areas.length, 1)
  const a = covered / total * 100
  const b = a + partial / total * 100
  const gradient = areas.length
    ? `conic-gradient(${colors.green} 0 ${a}%, #f0bd4a ${a}% ${b}%, ${colors.red} ${b}% 100%)`
    : '#e7eaf1'
  return <div className="flex flex-col sm:flex-row items-center gap-6">
    <div aria-label={`${covered} categories covered, ${partial} partial, ${needsWork} needing work`} role="img" className="relative w-40 h-40 rounded-full shrink-0" style={{ background: gradient }}>
      <div className="absolute rounded-full inset-5 bg-white flex flex-col items-center justify-center"><strong className="text-3xl" style={{ color: colors.navy }}>{areas.length ? Math.round((covered + partial * 0.5) / total * 100) : 0}%</strong><span className="text-xs" style={{ color: colors.muted }}>category coverage</span></div>
    </div>
    <div className="space-y-3 w-full">
      {[[colors.green, 'Covered'], ['#f0bd4a', 'Partially covered'], [colors.red, 'Needs work']].map(([color, label]) => <div key={String(label)} className="flex items-center text-sm"><span className="flex items-center gap-2" style={{ color: colors.navy }}><i className="w-3 h-3 rounded-full" style={{ background: String(color) }} />{label}</span></div>)}
    </div>
  </div>
}

export default function FeedbackScreen() {
  const sessionId = useSearchParams().get('session')
  const [session, setSession] = useState<Session | null>(null)
  const [message, setMessage] = useState('Loading your report…')
  const [tab, setTab] = useState<'transcript' | 'tips'>('transcript')
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    if (!sessionId) { setMessage('Select a session from your practice history.'); return }
    void (async () => {
      try {
        const response = await fetch(`/api/sessions/${sessionId}`)
        const result = await response.json()
        if (response.ok) { setSession(result.session); setMessage('') }
        else setMessage(result.error ?? 'Could not load this report.')
      } catch { setMessage('Could not load this report. Check your connection and try again.') }
    })()
  }, [sessionId])

  const answerByQuestion = useMemo(() => new Map((session?.answers ?? []).map((answer) => [answer.question_id, answer])), [session])
  const originals = useMemo(() => (session?.questions ?? []).filter((question) => !question.parent_question_id), [session])
  const followupsByParent = useMemo(() => {
    const result = new Map<string, Question[]>()
    for (const question of session?.questions ?? []) if (question.parent_question_id) result.set(question.parent_question_id, [...(result.get(question.parent_question_id) ?? []), question])
    return result
  }, [session])
  const areas = useMemo(() => {
    const result: Area[] = []
    const seen = new Set<string>()
    for (const question of originals) {
      const rubric = parseConcepts(question.concepts)
      const linked = [question, ...(followupsByParent.get(question.id) ?? [])]
      const matched = new Set(linked.flatMap((item) => answerByQuestion.get(item.id)?.matched_concepts ?? []).map((name) => name.toLowerCase()))
      const missing = new Set(linked.flatMap((item) => answerByQuestion.get(item.id)?.missing_concepts ?? []).map((name) => name.toLowerCase()))
      for (const concept of rubric) {
        const key = concept.name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        const hasAnyAnswer = linked.some((item) => answerByQuestion.has(item.id))
        const status: Area['status'] = matched.has(key) ? 'covered' : missing.has(key) || !hasAnyAnswer ? 'needs-work' : 'partial'
        result.push({ name: concept.name, status, question: question.prompt })
      }
    }
    // Old question banks may not have structured concepts. Keep the chart informative from stored evaluator results.
    if (!result.length) for (const question of originals) {
      const primary = answerByQuestion.get(question.id)
      for (const name of unique([...(primary?.matched_concepts ?? []), ...(primary?.missing_concepts ?? [])])) {
        const key = name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        result.push({ name, question: question.prompt, status: primary?.matched_concepts?.some((item) => item.toLowerCase() === key) ? 'covered' : 'needs-work' })
      }
    }
    return result
  }, [originals, followupsByParent, answerByQuestion])
  const categoryAreas = useMemo(() => {
    const categories = new Map<string, { name: string; scores: Array<number | null> }>()
    for (const question of originals) {
      const name = question.category?.trim() || 'Uncategorized'
      const key = name.toLocaleLowerCase()
      const category = categories.get(key) ?? { name, scores: [] }
      categories.set(key, category)
      const answer = answerByQuestion.get(question.id)
      category.scores.push(answer?.recovered_score ?? answer?.overall_score ?? null)
    }

    return [...categories.values()].map(({ name, scores }): CategoryArea => ({
      name,
      status: categoryCoverageStatus(scores),
    }))
  }, [originals, answerByQuestion])
  const weakQuestions = originals.map((question) => {
    const primary = answerByQuestion.get(question.id)
    const followups = (followupsByParent.get(question.id) ?? []).map((item) => answerByQuestion.get(item.id)).filter((item): item is Answer => Boolean(item))
    const recovered = new Set(followups.flatMap((answer) => answer.matched_concepts ?? []).map((name) => name.toLowerCase()))
    const originalGaps = primary?.missing_concepts ?? (primary ? [] : parseConcepts(question.concepts).map((concept) => concept.name))
    const missing = unique(originalGaps).filter((name) => !recovered.has(name.toLowerCase()))
    return { question, missing, primary }
  }).filter((item) => item.missing.length || (item.primary?.recovered_score ?? item.primary?.overall_score ?? 100) < 50)
  const pointsObtained = originals.reduce((sum, question) => {
    const answer = answerByQuestion.get(question.id)
    return sum + (answer?.overall_score == null ? 0 : Math.round(Number(answer.recovered_score ?? answer.overall_score)))
  }, 0)
  const pointsPossible = originals.length * 100

  const downloadReport = async () => {
    if (!session) return
    setDownloading(true)
    try {
      const { jsPDF } = await import('jspdf')
      const pdf = new jsPDF()
      const left = 16
      const width = 178
      let y = 18
      const addText = (text: string, size = 10, bold = false) => {
        pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size)
        const lines = pdf.splitTextToSize(text, width)
        const height = lines.length * (size * 0.45) + 3
        if (y + height > 280) { pdf.addPage(); y = 18 }
        pdf.text(lines, left, y); y += height
      }
      addText('Auxilio AI · Interview report', 18, true)
      addText(`${session.topic.name} · ${new Date(session.started_at).toLocaleString()}`)
      addText(`Overall: ${session.overall_score == null ? 'Not available' : `${Math.round(session.overall_score)}%`} · ${originals.length} main questions · ${session.questions.length - originals.length} follow-ups`)
      y += 3; addText('Question-bank category coverage', 14, true)
      addText(`Covered: ${categoryAreas.filter((item) => item.status === 'covered').length} · Partial: ${categoryAreas.filter((item) => item.status === 'partial').length} · Needs work: ${categoryAreas.filter((item) => item.status === 'needs-work').length}`)
      y += 2; addText('Question-bank categories', 12, true)
      for (const [status, label] of [['covered', 'Covered'], ['partial', 'Partially covered'], ['needs-work', 'Needs work']] as const) {
        const names = categoryAreas.filter((item) => item.status === status).map((item) => item.name)
        addText(`${label}: ${names.length ? names.join(', ') : 'None'}`)
      }
      if (categoryAreas.length) {
        const canvas = document.createElement('canvas')
        canvas.width = 240; canvas.height = 240
        const context = canvas.getContext('2d')
        if (context) {
          const slices = [
            { count: categoryAreas.filter((item) => item.status === 'covered').length, color: colors.green },
            { count: categoryAreas.filter((item) => item.status === 'partial').length, color: '#f0bd4a' },
            { count: categoryAreas.filter((item) => item.status === 'needs-work').length, color: colors.red },
          ].filter((slice) => slice.count > 0)
          let start = -Math.PI / 2
          for (const slice of slices) {
            const end = start + slice.count / categoryAreas.length * Math.PI * 2
            context.beginPath(); context.moveTo(120, 120); context.arc(120, 120, 112, start, end); context.closePath(); context.fillStyle = slice.color; context.fill()
            start = end
          }
          context.beginPath(); context.arc(120, 120, 68, 0, Math.PI * 2); context.fillStyle = '#ffffff'; context.fill()
          pdf.addImage(canvas.toDataURL('image/png'), 'PNG', left, y, 42, 42)
          y += 46
        }
      }
      if (areas.length) y += 3
      addText('Rubric concepts', 12, true)
      for (const area of areas) addText(`${area.status === 'covered' ? 'Covered' : area.status === 'partial' ? 'Partial' : 'Needs work'}: ${area.name}`)
      y += 3; addText('Weak areas and tips', 14, true)
      if (!weakQuestions.length) addText('No clear weak areas were recorded in this session.')
      for (const item of weakQuestions) {
        addText(item.question.prompt, 11, true)
        addText(`Question-specific advice: ${specificAdvice(item.primary, item.missing)}`)
      }
      // Boxes mirror the Transcript tab: titled, filled, rounded; a row of boxes moves to a new page together.
      const measure = (boxWidth: number, body: string) => {
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9)
        const lines: string[] = pdf.splitTextToSize(body, boxWidth - 8)
        return { lines, height: 11 + lines.length * 4.1 }
      }
      const boxRow = (boxes: Array<{ title: string; body: string; fill: string; titleColor: string }>) => {
        const gap = 4
        const boxWidth = (width - gap * (boxes.length - 1)) / boxes.length
        const measured = boxes.map((item) => measure(boxWidth, item.body))
        const height = Math.max(...measured.map((item) => item.height))
        if (y + height > 282) { pdf.addPage(); y = 18 }
        boxes.forEach((item, i) => {
          const x = left + i * (boxWidth + gap)
          pdf.setFillColor(item.fill); pdf.roundedRect(x, y, boxWidth, height, 3, 3, 'F')
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(item.titleColor); pdf.text(item.title, x + 4, y + 6)
          pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(colors.navy); pdf.text(measured[i].lines, x + 4, y + 11.5)
        })
        pdf.setTextColor('#000000')
        y += height + 3
      }
      const conceptList = (names: string[]) => names.length ? names.map((name) => `• ${name}`).join('\n') : 'None'
      y += 3; addText('Transcript', 14, true)
      session.questions.forEach((question) => {
        const answer = answerByQuestion.get(question.id)
        const score = answer?.recovered_score ?? answer?.overall_score
        y += 6 // text is drawn from its baseline, so leave room below the previous box
        addText(`${question.parent_question_id ? 'Follow-up' : `Question ${originals.findIndex((item) => item.id === question.id) + 1}`} · ${question.difficulty}${answer ? ` · Score ${score == null ? '—' : Math.round(Number(score))}/100` : ''}${answer?.recovered_score != null && answer.overall_score != null ? ` (${Math.round(Number(answer.overall_score))} before follow-up)` : ''}`, 9, true)
        addText(question.prompt, 11, true)
        y -= 2
        boxRow([{ title: 'Candidate response', body: answer?.is_skipped ? 'Skipped by candidate · Score 0/100' : answer?.answer_text || 'No answer recorded.', fill: '#EFF0F4', titleColor: colors.navy }])
        if (!answer) return
        boxRow([{ title: 'Feedback', body: answer.feedback && !isEvaluatorUnavailableMessage(answer.feedback) ? answer.feedback : 'No feedback was returned for this answer.', fill: '#E7EEFE', titleColor: colors.blue }])
        boxRow([
          { title: 'Matched concepts', body: conceptList(unique(answer.matched_concepts ?? [])), fill: '#F3FBE1', titleColor: colors.green },
          { title: 'Missing concepts', body: conceptList(unique(answer.missing_concepts ?? [])), fill: '#FBEDEC', titleColor: colors.red },
        ])
      })
      pdf.save(`auxilio-interview-report-${session.id.slice(0, 8)}.pdf`)
    } catch (error) {
      console.error('Could not create interview PDF', error)
      setMessage('The PDF could not be created. Please try again.')
    } finally { setDownloading(false) }
  }

  if (!session) return <div className="min-h-screen p-12" style={{ background: colors.background, color: colors.navy }}>{message}</div>
  const numberOfFollowups = session.questions.length - originals.length
  return <div className="min-h-screen p-6 md:p-10" style={{ background: colors.background }}>
    <div className="max-w-6xl mx-auto">
      <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-5 mb-7">
        <div><span className="inline-flex rounded-full px-3 py-1 text-xs font-bold" style={{ background: 'rgba(199,239,102,0.4)', color: colors.navy }}>{session.status === 'completed' ? '✓ Session complete' : 'Session in progress'}</span><h1 className="text-3xl md:text-4xl font-extrabold mt-3" style={{ color: colors.navy }}>Interview report</h1><p className="mt-2" style={{ color: colors.muted }}>{session.topic.name} · {originals.length} questions · {numberOfFollowups} follow-ups</p></div>
        <div className="flex items-center gap-4"><div className="text-right"><strong className="text-3xl" style={{ color: colors.navy }}>{session.overall_score == null ? '—' : `${Math.round(session.overall_score)}%`}</strong><p className="text-xs" style={{ color: colors.muted }}>overall score</p></div><button onClick={() => void downloadReport()} disabled={downloading} className="rounded-xl px-4 py-3 text-sm font-bold disabled:opacity-60" style={{ background: colors.lime, color: colors.navy }}>{downloading ? 'Preparing PDF…' : 'Download report'}</button></div>
      </header>
      <div className="grid sm:grid-cols-3 gap-4 mb-7" aria-label="Score summary">
        <Summary label="Points" value={session.overall_score == null ? '—' : `${pointsObtained} / ${pointsPossible}`} bg={colors.navy} fg="white" />
        <Summary label="Main questions" value={String(originals.length)} bg={colors.blue} fg="white" />
        <Summary label="Follow-ups" value={String(numberOfFollowups)} bg={colors.lime} fg={colors.navy} />
      </div>
        <section className="rounded-3xl bg-white p-6 md:p-8 shadow-sm mb-7"><h2 className="text-xl font-bold mb-5" style={{ color: colors.navy }}>Question-bank category coverage</h2><CoverageChart areas={categoryAreas} />
          <div className="mt-8 border-t pt-6" style={{ borderColor: 'rgba(17,53,139,0.1)' }}>
            <h3 className="font-bold mb-4" style={{ color: colors.navy }}>Question-bank categories</h3>
            <div className="grid md:grid-cols-3 gap-4">
              {([
                ['covered', 'Covered categories', colors.green],
                ['partial', 'Partially covered categories', '#b47b00'],
                ['needs-work', 'Categories to review', colors.red],
              ] as const).map(([status, label, color]) => {
                const names = categoryAreas.filter((item) => item.status === status).map((item) => item.name)
                return <div key={status} className="rounded-2xl p-4" style={{ background: colors.background }}>
                  <p className="text-sm font-bold mb-2" style={{ color }}>{label}</p>
                  {names.length ? <ul className="space-y-1">{names.map((name) => <li key={name} className="text-sm" style={{ color: colors.navy }}>{name}</li>)}</ul> : <p className="text-sm" style={{ color: colors.muted }}>None</p>}
                </div>
              })}
            </div>
          </div>
          {!areas.length && <p className="text-sm mt-5" style={{ color: colors.muted }}>This question bank has no structured rubric concepts to chart. Review the answer feedback below for recorded strengths and gaps.</p>}
        </section>
      <div className="flex gap-2 border-b mb-6" role="tablist" aria-label="Interview report sections">
        {([['transcript', 'Transcript'], ['tips', 'Improvement tips']] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="px-4 py-3 text-sm font-bold border-b-2" style={{ color: tab === id ? colors.navy : colors.muted, borderColor: tab === id ? colors.blue : 'transparent' }}>{label}</button>)}
      </div>

      {tab === 'tips' ? <section className="rounded-3xl bg-white p-6 md:p-8 shadow-sm" role="tabpanel"><div className="flex flex-wrap justify-between gap-3 mb-5"><div><h2 className="text-xl font-bold" style={{ color: colors.navy }}>Weak areas and next steps</h2><p className="text-sm mt-1" style={{ color: colors.muted }}>Gaps filled by follow-up answers are excluded.</p></div><span className="rounded-full px-3 py-1 h-fit text-xs font-bold" style={{ background: 'rgba(97,146,252,0.1)', color: colors.navy }}>{weakQuestions.length} areas to review</span></div>
          {weakQuestions.length ? <div className="space-y-4">{weakQuestions.map(({ question, missing, primary }, index) => <article key={question.id} className="rounded-2xl p-5" style={{ background: colors.background }}><p className="text-xs uppercase font-bold" style={{ color: colors.blue }}>Review area {index + 1}</p><h3 className="font-bold mt-1" style={{ color: colors.navy }}>{question.prompt}</h3><p className="text-sm mt-3" style={{ color: colors.muted }}><strong style={{ color: colors.navy }}>Question-specific advice:</strong> {specificAdvice(primary, missing)}</p></article>)}</div> : <p className="rounded-2xl p-5 text-sm" style={{ color: colors.green, background: 'rgba(47,125,50,0.08)' }}>No unresolved weak areas were identified in this session.</p>}
        </section> : <section className="space-y-4" role="tabpanel">
        {session.questions.map((question) => {
          const answer = answerByQuestion.get(question.id)
          const mainIndex = originals.findIndex((item) => item.id === question.id)
          const parentIndex = originals.findIndex((item) => item.id === question.parent_question_id)
          // Same per-question value the points total uses, so the cards add up to it.
          const score = answer?.recovered_score ?? answer?.overall_score
          return <article key={question.id} className="rounded-3xl bg-white p-6 md:p-7 shadow-sm" style={{ borderLeft: `4px solid ${question.parent_question_id ? colors.lime : colors.blue}` }}>
            <div className="flex justify-between gap-4">
              <p className="text-xs uppercase font-bold" style={{ color: colors.blue }}>{question.parent_question_id ? <span className="mr-2 rounded-full px-3 py-1 tracking-wider" style={{ background: colors.lime, color: colors.navy }}>Follow-up to question {parentIndex + 1}</span> : `Question ${mainIndex + 1} · `}{question.difficulty}</p>
              {answer && <p className="shrink-0 text-right" style={{ color: colors.navy }}><strong className="text-xl">{score == null ? '—' : Math.round(Number(score))}</strong><span className="text-xs" style={{ color: colors.muted }}> / 100</span>{answer.recovered_score != null && answer.overall_score != null && <span className="block text-xs" style={{ color: colors.muted }}>{Math.round(Number(answer.overall_score))} before follow-up</span>}</p>}
            </div>
            <h2 className="text-lg font-bold mt-2" style={{ color: colors.navy }}>{question.prompt}</h2>
            <div className="rounded-2xl p-4 mt-5" style={{ background: colors.background }}>
              <p className="text-sm font-bold mb-2" style={{ color: colors.navy }}>Candidate response</p>
              <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: colors.navy }}>{answer?.is_skipped ? 'Skipped by candidate · Score 0/100' : answer?.answer_text || 'No response recorded.'}</p>
            </div>
            {answer && <div className="rounded-2xl p-4 mt-3" style={{ background: 'rgba(97,146,252,0.1)' }}>
              <p className="text-sm font-bold mb-2" style={{ color: colors.blue }}>Feedback</p>
              <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: colors.navy }}>{answer.feedback && !isEvaluatorUnavailableMessage(answer.feedback) ? answer.feedback : 'No feedback was returned for this answer.'}</p>
            </div>}
            {answer && <div className="grid sm:grid-cols-2 gap-3 mt-4">
              {([
                ['Matched concepts', 'Covered in your answer. Synonyms and equivalent wording count.', unique(answer.matched_concepts ?? []), 'rgba(199,239,102,0.25)', colors.green],
                ['Missing concepts', 'Not covered. Marks were deducted for these.', unique(answer.missing_concepts ?? []), 'rgba(194,65,59,0.07)', colors.red],
              ] as const).map(([label, hint, names, background, color]) => <div key={label} className="rounded-2xl p-4" style={{ background }}>
                <p className="text-sm font-bold" style={{ color }}>{label}</p>
                <p className="text-xs mb-2" style={{ color: colors.muted }}>{hint}</p>
                {names.length ? <ul className="flex flex-wrap gap-2">{names.map((name) => <li key={name} className="rounded-full bg-white px-3 py-1 text-sm" style={{ color: colors.navy }}>{name}</li>)}</ul> : <p className="text-sm" style={{ color: colors.muted }}>None</p>}
              </div>)}
            </div>}
            {answer && <p className="text-xs mt-3" style={{ color: colors.muted }}>{answer.answer_source === 'voice' ? 'Transcribed voice response' : 'Written response'}</p>}
          </article>
        })}
      </section>}
      <div className="flex flex-wrap gap-3 mt-8"><Link href="/dashboard" className="inline-block px-5 py-3 rounded-xl font-bold text-sm" style={{ background: colors.lime, color: colors.navy }}>Practice another topic</Link><Link href="/dashboard/history" className="inline-block px-5 py-3 rounded-xl font-bold text-sm bg-white" style={{ color: colors.navy }}>Practice history</Link></div>
    </div>
  </div>
}

function Summary({ label, value, bg, fg }: { label: string; value: string; bg: string; fg: string }) {
  return <div className="rounded-2xl p-5 shadow-sm" style={{ background: bg, color: fg }}><p className="text-sm font-semibold">{label}</p><p className="text-3xl font-extrabold mt-1">{value}</p></div>
}
