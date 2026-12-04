"use client"

import { ReactNode, useEffect } from 'react'
import { ConceptDraft, QuestionDraft, emptyConcept } from '@/lib/questionDrafts'

// Theme tokens from auxilio-ai-design.md; red is only for destructive confirms.
export const colors = { cloud: '#EFF0F4', blue: '#6192FC', navy: '#11358B', lime: '#C7EF66', muted: 'rgba(17,53,139,0.55)', danger: '#DC2626' }
export const inputStyle = { border: '1.5px solid rgba(97,146,252,0.28)', color: colors.navy, background: 'white' }
export const cardStyle = { background: 'white', boxShadow: '0 4px 20px rgba(17,53,139,0.07)' }
export const inputClass = 'w-full rounded-xl mt-2 px-4 py-3 outline-none text-sm'

export function AdminPage({ title, subtitle, action, children }: { title: string; subtitle: string; action?: ReactNode; children: ReactNode }) {
  return <div className="min-h-screen p-4 sm:p-8 md:p-12" style={{ background: colors.cloud }}>
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-widest" style={{ color: colors.blue }}>Admin workspace</p>
        <h1 className="text-3xl font-extrabold mt-1" style={{ color: colors.navy }}>{title}</h1>
        <p className="text-sm mt-2" style={{ color: colors.muted }}>{subtitle}</p>
      </div>
      {action}
    </div>
    {children}
  </div>
}

export function Notice({ message, tone = 'error' }: { message: string; tone?: 'error' | 'success' | 'muted' }) {
  if (!message) return null
  const color = tone === 'success' ? '#2f7d32' : tone === 'muted' ? colors.muted : '#b42318'
  return <p role={tone === 'error' ? 'alert' : 'status'} className="text-sm mb-4" style={{ color }}>{message}</p>
}

export function ConfirmModal({ title, body, confirmLabel, busy, onConfirm, onCancel }: { title: string; body: ReactNode; confirmLabel: string; busy?: boolean; onConfirm: () => void; onCancel: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onCancel])
  return <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(17,53,139,0.35)' }} onClick={() => { if (!busy) onCancel() }}>
    <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-2xl p-6" style={cardStyle} onClick={(event) => event.stopPropagation()}>
      <h2 id="confirm-title" className="font-bold text-lg mb-3" style={{ color: colors.navy }}>{title}</h2>
      <div className="text-sm mb-6" style={{ color: colors.muted }}>{body}</div>
      <div className="flex justify-end gap-3">
        <button type="button" autoFocus disabled={busy} onClick={onCancel} className="px-4 py-2.5 rounded-xl font-bold text-sm" style={{ background: colors.cloud, color: colors.navy }}>Cancel</button>
        <button type="button" disabled={busy} onClick={onConfirm} className="px-4 py-2.5 rounded-xl font-bold text-sm text-white disabled:opacity-60" style={{ background: colors.danger }}>{busy ? 'Working…' : confirmLabel}</button>
      </div>
    </div>
  </div>
}

export function QuestionFields({ value, onChange, idPrefix }: { value: QuestionDraft; onChange: (value: QuestionDraft) => void; idPrefix: string }) {
  const setConcept = (index: number, patch: Partial<ConceptDraft>) => onChange({ ...value, concepts: value.concepts.map((concept, i) => (i === index ? { ...concept, ...patch } : concept)) })
  const label = 'text-sm font-semibold block mb-4'
  const optional = <span className="font-normal" style={{ color: colors.muted }}>(optional)</span>
  const pointCount = value.concepts.filter((concept) => concept.name.trim()).length
  const pointShare = pointCount ? Math.round((100 / pointCount) * 10) / 10 : 100
  return <div>
    <div className="grid sm:grid-cols-3 gap-x-4">
      <label className={label} style={{ color: colors.navy }}>Difficulty
        <select value={value.difficulty} onChange={(event) => onChange({ ...value, difficulty: event.target.value })} className={inputClass} style={inputStyle}>
          <option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option>
        </select>
      </label>
      <label className={label} style={{ color: colors.navy }}>Category {optional}
        <input value={value.category} onChange={(event) => onChange({ ...value, category: event.target.value })} placeholder="e.g. Git" className={inputClass} style={inputStyle} />
      </label>
      <label className={label} style={{ color: colors.navy }}>Competency {optional}
        <input value={value.competency} onChange={(event) => onChange({ ...value, competency: event.target.value })} placeholder="e.g. version_control" className={inputClass} style={inputStyle} />
      </label>
    </div>
    <label className={label} style={{ color: colors.navy }}>Question
      <textarea required value={value.prompt} onChange={(event) => onChange({ ...value, prompt: event.target.value })} rows={3} placeholder="Ask a focused interview question…" className={`${inputClass} resize-y`} style={inputStyle} />
    </label>
    <label className={label} style={{ color: colors.navy }}>Reference answer <span className="font-normal" style={{ color: colors.muted }}>(never shown to learners)</span>
      <textarea required value={value.referenceAnswer} onChange={(event) => onChange({ ...value, referenceAnswer: event.target.value })} rows={4} placeholder="Describe an excellent answer for the evaluator…" className={`${inputClass} resize-y`} style={inputStyle} />
    </label>
    <label className={label} style={{ color: colors.navy }}>Evaluation criteria {optional}
      <textarea value={value.evaluationCriteria} onChange={(event) => onChange({ ...value, evaluationCriteria: event.target.value })} rows={2} placeholder="What the AI evaluator should check, e.g. effect on commit history and shared-branch safety" className={`${inputClass} resize-y`} style={inputStyle} />
    </label>
    <fieldset className="rounded-2xl p-4 mb-4" style={{ background: colors.cloud }}>
      <legend className="sr-only">Concepts</legend>
      <p className="font-bold text-sm mb-1" style={{ color: colors.navy }}>Concepts</p>
      <p className="text-xs mb-3" style={{ color: colors.muted }}>One concept per idea a correct answer must contain. Keywords (comma-separated) earn the concept instantly; the AI also gives credit for other wording (covered = full, partial = half). The score is split equally: each concept is worth {pointShare}% of this question. Words that also appear in the question don't earn credit by themselves; the AI checks that the answer actually explains them.</p>
      <div className="space-y-2">
        <div aria-hidden className="hidden sm:grid grid-cols-[1fr_1.4fr_auto] gap-2 text-xs font-semibold" style={{ color: colors.muted }}><span>Concept name</span><span>Keywords</span><span className="w-8" /></div>
        {value.concepts.map((concept, index) => <div key={index} className="grid sm:grid-cols-[1fr_1.4fr_auto] gap-2">
          <input aria-label={`Concept ${index + 1} name`} id={`${idPrefix}-concept-${index}`} value={concept.name} onChange={(event) => setConcept(index, { name: event.target.value })} placeholder="e.g. rebase creates linear history" className="rounded-xl px-3 py-2.5 outline-none text-sm min-w-0" style={inputStyle} />
          <input aria-label={`Concept ${index + 1} keywords`} value={concept.keywords} onChange={(event) => setConcept(index, { keywords: event.target.value })} placeholder="linear history, linear commit history" className="rounded-xl px-3 py-2.5 outline-none text-sm min-w-0" style={inputStyle} />
          <button type="button" aria-label={`Remove concept ${index + 1}`} title="Remove concept" onClick={() => onChange({ ...value, concepts: value.concepts.filter((_, i) => i !== index) })} className="rounded-xl px-3 font-bold" style={{ background: 'white', color: colors.navy }}>×</button>
        </div>)}
      </div>
      <button type="button" onClick={() => onChange({ ...value, concepts: [...value.concepts, emptyConcept()] })} className="mt-3 rounded-xl px-4 py-2 font-bold text-sm text-white" style={{ background: colors.blue }}>+ Add concept</button>
    </fieldset>
    <fieldset className="rounded-2xl p-4" style={{ background: colors.cloud }}>
      <legend className="sr-only">Follow-up question</legend>
      <p className="font-bold text-sm mb-1" style={{ color: colors.navy }}>Follow-up question {optional}</p>
      <p className="text-xs mb-3" style={{ color: colors.muted }}>Asked when an answer misses the expected concepts. Leave empty to let the AI write one for weak answers.</p>
      <label className={label} style={{ color: colors.navy }}>Counterquestion
        <input value={value.counterquestionText} onChange={(event) => onChange({ ...value, counterquestionText: event.target.value })} placeholder="e.g. Why should you avoid rebasing a shared branch?" className={inputClass} style={inputStyle} />
      </label>
      <div className="grid sm:grid-cols-[1fr_9rem] gap-x-4">
        <label className="text-sm font-semibold block" style={{ color: colors.navy }}>Expected concepts <span className="font-normal" style={{ color: colors.muted }}>(separate with ;)</span>
          <input value={value.followupExpectedConcepts} onChange={(event) => onChange({ ...value, followupExpectedConcepts: event.target.value })} placeholder="rewrites commit history; collaborators must reconcile" className={inputClass} style={inputStyle} />
        </label>
        <label className="text-sm font-semibold block" style={{ color: colors.navy }}>Max follow-ups
          <input type="number" min={0} max={3} step={1} value={value.maxCounterquestions} onChange={(event) => onChange({ ...value, maxCounterquestions: Number(event.target.value) })} className={inputClass} style={inputStyle} />
        </label>
      </div>
    </fieldset>
  </div>
}

export function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
}
