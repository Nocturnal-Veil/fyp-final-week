"use client"

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { QuestionDraft, StoredQuestionRow, emptyQuestion, fromStoredQuestion, toQuestionPayload } from '@/lib/questionDrafts'
import { AdminPage, ConfirmModal, Notice, QuestionFields, cardStyle, colors, inputClass, inputStyle } from '@/screens/AdminUi'

type StoredQuestion = StoredQuestionRow & { id: string; is_active: boolean }

const jsonRequest = (method: string, body: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export default function AdminBankEditor({ topicId, startAdding, openQuestionId }: { topicId: string; startAdding?: boolean; openQuestionId?: string }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [questions, setQuestions] = useState<StoredQuestion[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, QuestionDraft>>({})
  const [openId, setOpenId] = useState(openQuestionId ?? '')
  const [newDraft, setNewDraft] = useState<QuestionDraft | null>(startAdding ? emptyQuestion() : null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [pendingDelete, setPendingDelete] = useState<StoredQuestion | null>(null)

  const load = useCallback(async () => {
    const response = await fetch(`/api/admin/banks/${topicId}`)
    const result = await response.json()
    if (!response.ok) { setError(result.error ?? 'Could not load this bank.'); return }
    setName(result.bank.name); setDescription(result.bank.description ?? '')
    setQuestions(result.questions)
    setDrafts(Object.fromEntries(result.questions.map((question: StoredQuestion) => [question.id, fromStoredQuestion(question)])))
  }, [topicId])

  useEffect(() => { void load() }, [load])
  useEffect(() => { if (openQuestionId && questions) document.getElementById(`question-${openQuestionId}`)?.scrollIntoView({ block: 'start' }) }, [openQuestionId, questions])

  const run = async (key: string, request: () => Promise<Response>, success: string) => {
    setBusy(key); setMessage(''); setError('')
    const response = await request()
    const result = await response.json()
    setBusy('')
    if (!response.ok) { setError(result.error ?? 'Something went wrong.'); return null }
    setMessage(success)
    return result
  }

  const saveBank = () => run('bank', () => fetch(`/api/admin/banks/${topicId}`, jsonRequest('PATCH', { name, description })), 'Bank details saved.')

  const saveQuestion = async (id: string) => {
    const payload = toQuestionPayload(drafts[id])
    if (!payload.concepts.length) { setError('Add at least one concept before saving.'); return }
    if (await run(id, () => fetch(`/api/admin/questions/${id}`, jsonRequest('PATCH', payload)), 'Question saved.')) await load()
  }

  const addQuestion = async () => {
    if (!newDraft) return
    const payload = toQuestionPayload(newDraft)
    if (!payload.concepts.length) { setError('Add at least one concept before saving.'); return }
    if (await run('new', () => fetch('/api/admin/questions', jsonRequest('POST', { ...payload, topicId })), 'Question added.')) { setNewDraft(null); await load() }
  }

  const restore = async (id: string) => {
    if (await run(id, () => fetch(`/api/admin/questions/${id}`, jsonRequest('PATCH', { isActive: true })), 'Question restored — learners can practise it again.')) await load()
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    const result = await run('delete', () => fetch(`/api/admin/questions/${pendingDelete.id}`, { method: 'DELETE' }), '')
    setPendingDelete(null)
    if (result) { setMessage(result.archived ? 'This question was used in past interviews, so it was archived instead of deleted.' : 'Question deleted.'); await load() }
  }

  const button = 'px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50'

  return <AdminPage title={name || 'Question bank'} subtitle="Edit questions, reference answers, and the concepts answers are scored on."
    action={<Link href="/dashboard/admin/banks" className="text-sm font-semibold" style={{ color: colors.blue }}>← All question banks</Link>}>
    <div className="max-w-4xl">
      <Notice message={message} tone="success" />
      <Notice message={error} />
      {!questions && !error && <Notice tone="muted" message="Loading questions…" />}
      {questions && <>
        <section className="rounded-2xl p-6 mb-6" style={cardStyle}>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="text-sm font-semibold" style={{ color: colors.navy }}>Bank name<input value={name} onChange={(event) => setName(event.target.value)} className={inputClass} style={inputStyle} /></label>
            <label className="text-sm font-semibold" style={{ color: colors.navy }}>Description<input value={description} onChange={(event) => setDescription(event.target.value)} className={inputClass} style={inputStyle} /></label>
          </div>
          <div className="flex justify-end mt-4"><button type="button" disabled={busy === 'bank'} onClick={() => void saveBank()} className={button} style={{ background: colors.lime, color: colors.navy }}>{busy === 'bank' ? 'Saving…' : 'Save details'}</button></div>
        </section>

        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg" style={{ color: colors.navy }}>Questions ({questions.length})</h2>
          {!newDraft && <button type="button" onClick={() => setNewDraft(emptyQuestion())} className={`${button} text-white`} style={{ background: colors.blue }}>+ Add question</button>}
        </div>

        {newDraft && <section className="rounded-2xl p-6 mb-4" style={{ ...cardStyle, border: `2px solid ${colors.lime}` }}>
          <p className="font-bold text-sm mb-4" style={{ color: colors.navy }}>New question</p>
          <QuestionFields idPrefix="new" value={newDraft} onChange={setNewDraft} />
          <div className="flex justify-end gap-3 mt-5">
            <button type="button" onClick={() => setNewDraft(null)} className={button} style={{ background: colors.cloud, color: colors.navy }}>Cancel</button>
            <button type="button" disabled={busy === 'new'} onClick={() => void addQuestion()} className={button} style={{ background: colors.lime, color: colors.navy }}>{busy === 'new' ? 'Adding…' : 'Add to bank'}</button>
          </div>
        </section>}

        {questions.length === 0 && !newDraft && <p className="text-sm" style={{ color: colors.muted }}>This bank has no questions yet.</p>}
        <div className="space-y-3">
          {questions.map((question, index) => {
            const isOpen = openId === question.id
            return <section key={question.id} id={`question-${question.id}`} className="rounded-2xl overflow-hidden" style={cardStyle}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? '' : question.id)} className="w-full text-left p-5 flex items-start gap-3">
                <span className="text-xs font-bold mt-0.5" style={{ color: colors.blue }}>{index + 1}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-sm leading-relaxed" style={{ color: colors.navy }}>{question.prompt}</span>
                  <span className="flex flex-wrap gap-1.5 mt-2">
                    <span className="text-xs px-2 py-1 rounded-md capitalize" style={{ background: 'rgba(97,146,252,0.12)', color: colors.blue }}>{question.difficulty}</span>
                    {!question.is_active && <span className="text-xs px-2 py-1 rounded-md" style={{ background: colors.cloud, color: colors.muted }}>Archived</span>}
                    {question.concepts.map((concept) => <span key={concept.name} className="text-xs px-2 py-1 rounded-full" style={{ background: colors.cloud, color: 'rgba(17,53,139,0.7)' }}>{concept.name}</span>)}
                  </span>
                </span>
                <span aria-hidden className="text-sm" style={{ color: colors.navy }}>{isOpen ? '▲' : '▼'}</span>
              </button>
              {isOpen && drafts[question.id] && <div className="px-5 pb-5">
                <QuestionFields idPrefix={question.id} value={drafts[question.id]} onChange={(value) => setDrafts((items) => ({ ...items, [question.id]: value }))} />
                <div className="flex flex-wrap justify-end gap-3 mt-5">
                  {question.is_active
                    ? <button type="button" onClick={() => setPendingDelete(question)} className={button} style={{ background: 'white', color: colors.danger, border: `1.5px solid ${colors.danger}` }}>Delete</button>
                    : <button type="button" disabled={busy === question.id} onClick={() => void restore(question.id)} className={`${button} text-white`} style={{ background: colors.blue }}>Restore</button>}
                  <button type="button" disabled={busy === question.id} onClick={() => void saveQuestion(question.id)} className={button} style={{ background: colors.lime, color: colors.navy }}>{busy === question.id ? 'Saving…' : 'Save changes'}</button>
                </div>
              </div>}
            </section>
          })}
        </div>
      </>}
    </div>
    {pendingDelete && <ConfirmModal
      title="Delete this question?"
      body={<>“{pendingDelete.prompt}” will be removed from the bank. If learners already answered it, it is archived instead so their history stays intact.</>}
      confirmLabel="Delete question"
      busy={busy === 'delete'}
      onConfirm={confirmDelete}
      onCancel={() => setPendingDelete(null)} />}
  </AdminPage>
}
