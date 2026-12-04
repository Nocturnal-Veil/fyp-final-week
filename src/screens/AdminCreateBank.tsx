"use client"

import { useRouter } from 'next/navigation'
import { ChangeEvent, FormEvent, useState } from 'react'
import { QuestionDraft, emptyQuestion, parseQuestionFile, toQuestionPayload } from '@/lib/questionDrafts'
import { AdminPage, Notice, QuestionFields, cardStyle, colors, inputClass, inputStyle } from '@/screens/AdminUi'

export default function AdminCreateBank() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [questions, setQuestions] = useState<QuestionDraft[]>([emptyQuestion()])
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [importMessage, setImportMessage] = useState('')

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const imported = parseQuestionFile(file.name, await file.text())
      // Replace the untouched starter card instead of leaving it empty at the top.
      setQuestions((current) => [...current.filter((question) => question.prompt.trim() || question.referenceAnswer.trim()), ...imported])
      setImportMessage(`Imported ${imported.length} question${imported.length === 1 ? '' : 's'}. Review them below, then save.`)
    } catch (error) {
      setImportMessage(error instanceof Error ? error.message : 'Could not read that file.')
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setMessage('')
    const payload = questions.map(toQuestionPayload)
    const missing = payload.findIndex((question) => !question.concepts.length)
    if (missing >= 0) { setMessage(`Question ${missing + 1} needs at least one concept.`); return }
    setSaving(true)
    const response = await fetch('/api/admin/banks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, description, questions: payload }) })
    const result = await response.json()
    setSaving(false)
    if (!response.ok) { setMessage(result.error ?? 'Could not save the question bank.'); return }
    router.push(`/dashboard/admin/banks?created=${encodeURIComponent(name.trim())}`)
  }

  return <AdminPage title="Create Question Bank" subtitle="Name the bank, add its questions, then save once.">
    <form onSubmit={submit} className="max-w-4xl space-y-6">
      <section className="rounded-2xl p-6" style={cardStyle}>
        <h2 className="font-bold text-lg mb-4" style={{ color: colors.navy }}>1. Bank details</h2>
        <label className="text-sm font-semibold block mb-4" style={{ color: colors.navy }}>Bank name
          <input required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. System Design" className={inputClass} style={inputStyle} />
        </label>
        <label className="text-sm font-semibold block" style={{ color: colors.navy }}>Description <span className="font-normal" style={{ color: colors.muted }}>(optional)</span>
          <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What this bank covers" className={inputClass} style={inputStyle} />
        </label>
      </section>

      <section className="rounded-2xl p-6" style={cardStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <h2 className="font-bold text-lg" style={{ color: colors.navy }}>2. Questions ({questions.length})</h2>
          <label className="px-4 py-2 rounded-xl font-bold text-sm cursor-pointer text-white focus-within:outline focus-within:outline-2" style={{ background: colors.blue }}>
            Import CSV/JSON
            <input type="file" accept=".csv,.json,text/csv,application/json" onChange={importFile} className="sr-only" />
          </label>
        </div>
        <p className="text-xs mb-5" style={{ color: colors.muted }}>Uses the same columns as the built-in banks: <code>category, competency, difficulty, prompt, reference_answer, evaluation_criteria, counterquestion_text, followup_expected_concepts, max_counterquestions, concepts</code>. Only difficulty, prompt, reference_answer and concepts are required. In CSV, write concepts as <code>name: keyword1, keyword2 | name2: keyword3</code> or as JSON. In JSON, use {'concepts: [{ "name": "concept name", "keywords": ["keyword"] }]'}. Concepts are weighted equally.</p>
        <Notice message={importMessage} tone={importMessage.startsWith('Imported') ? 'success' : 'error'} />
        <div className="space-y-5">
          {questions.map((question, index) => <div key={index} className="rounded-2xl p-5" style={{ border: '1.5px solid rgba(97,146,252,0.2)' }}>
            <div className="flex items-center justify-between mb-4">
              <p className="font-bold text-sm" style={{ color: colors.navy }}>Question {index + 1}</p>
              {questions.length > 1 && <button type="button" onClick={() => setQuestions((items) => items.filter((_, i) => i !== index))} className="text-sm font-semibold" style={{ color: colors.blue }}>Remove</button>}
            </div>
            <QuestionFields idPrefix={`q${index}`} value={question} onChange={(value) => setQuestions((items) => items.map((item, i) => (i === index ? value : item)))} />
          </div>)}
        </div>
        <button type="button" onClick={() => setQuestions((items) => [...items, emptyQuestion()])} className="mt-5 w-full py-3 rounded-xl font-bold text-sm" style={{ border: `1.5px dashed ${colors.blue}`, color: colors.blue }}>+ Add another question</button>
      </section>

      <Notice message={message} />
      <button disabled={saving} className="w-full py-3 rounded-xl font-bold text-sm disabled:opacity-50" style={{ background: colors.lime, color: colors.navy }}>{saving ? 'Saving question bank…' : `Save bank with ${questions.length} question${questions.length === 1 ? '' : 's'}`}</button>
    </form>
  </AdminPage>
}
