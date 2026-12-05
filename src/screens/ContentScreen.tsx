"use client"

import { useEffect, useRef, useState } from 'react'
import Dialog from './Dialog'
import { useRouter } from 'next/navigation'
import { maxQuestionsForPages } from '@/lib/documentQuestions'

type DocumentItem = {
  id: string
  original_name: string
  file_size: number
  page_count: number | null
  status: 'processing' | 'ready' | 'failed'
  error_message?: string | null
}

const COUNT_CHOICES = [5, 8, 10, 15]
const DIFFICULTIES = [['mixed', 'Mixed'], ['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']] as const

export default function ContentScreen() {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)

  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState<string | null>(null) // file name while uploading
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<DocumentItem | null>(null)
  // Setup panel and generation state belong to one card at a time.
  const [setupId, setSetupId] = useState<string | null>(null)
  const [count, setCount] = useState('8')
  const [difficulty, setDifficulty] = useState('mixed')
  const [generatingId, setGeneratingId] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [cardError, setCardError] = useState<{ id: string; message: string } | null>(null)

  const loadDocuments = async () => {
    const response = await fetch('/api/documents')
    const result = await response.json()
    if (response.ok) setDocuments(result.documents ?? [])
    else setError(result.error ?? 'Could not load your documents.')
  }

  useEffect(() => { void loadDocuments() }, [])

  useEffect(() => {
    if (!generatingId) return
    setElapsed(0)
    const timer = window.setInterval(() => setElapsed((seconds) => seconds + 1), 1000)
    return () => window.clearInterval(timer)
  }, [generatingId])

  const upload = async (file: File) => {
    setError('')
    // Server/network upload failures go to the browser console only; duplicate, type and size notices are shown on screen.
    const fail = (message: string, detail?: unknown) => console.error('[upload]', file.name, message, detail ?? '')
    if (file.type !== 'application/pdf') { setError('Only PDF files are accepted.'); return }
    // Mirrors MAX_DOCUMENT_SIZE in src/lib/documents.ts (server-only module).
    if (file.size > 10 * 1024 * 1024) { setError('PDF files must be between 1 byte and 10 MB.'); return }
    if (documents.some((document) => document.original_name === file.name && document.file_size === file.size && document.status !== 'failed')) {
      setError(`"${file.name}" is already uploaded. Delete the existing copy first if you want to upload it again.`); return
    }
    setUploading(file.name)
    try {
      const form = new FormData()
      form.append('file', file)
      const response = await fetch('/api/documents', { method: 'POST', body: form })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        const message = result.error ?? `Upload failed (HTTP ${response.status}).`
        if (message.includes('already uploaded')) setError(message)
        else fail(message, result)
        return
      }
      setDocuments((current) => [result.document, ...current])
    } catch (networkError) {
      fail('Could not reach the server.', networkError)
    } finally {
      setUploading(null)
    }
  }

  const openSetup = (document: DocumentItem) => {
    setSetupId(document.id)
    setCount(String(Math.min(8, maxQuestionsForPages(document.page_count))))
    setDifficulty('mixed')
    setCardError(null)
  }

  const generate = async (document: DocumentItem) => {
    setCardError(null)
    setGeneratingId(document.id)
    // A crashed or timed-out server returns HTML, not JSON; without this the card would spin forever.
    try {
      const response = await fetch(`/api/documents/${document.id}/questions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: Number(count), difficulty }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) { setCardError({ id: document.id, message: result.error ?? 'Question generation failed. Please try again.' }); return }
      const sessionResponse = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topicId: result.topicId, documentId: document.id, questionIds: result.questions.map((question: { id: string }) => question.id) }),
      })
      const sessionResult = await sessionResponse.json().catch(() => ({}))
      if (!sessionResponse.ok) { setCardError({ id: document.id, message: sessionResult.error ?? 'Could not start the interview.' }); return }
      router.push(`/dashboard/interview-content?session=${sessionResult.session.id}`)
    } catch {
      setCardError({ id: document.id, message: 'Could not reach the server. Check your connection and try again.' })
    } finally {
      setGeneratingId(null)
    }
  }

  const remove = async (document: DocumentItem) => {
    setError('')
    setDeletingId(document.id)
    try {
      const response = await fetch(`/api/documents/${document.id}`, { method: 'DELETE' })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) { setError(result.error ?? 'Could not delete the document.'); return }
      setDocuments((current) => current.filter((item) => item.id !== document.id))
      if (setupId === document.id) setSetupId(null)
    } catch {
      setError('Could not reach the server. Check your connection and try again.')
    } finally {
      setDeletingId(null)
      setConfirmDelete(null)
    }
  }

  const setupDocument = documents.find((document) => document.id === setupId)
  const max = maxQuestionsForPages(setupDocument?.page_count ?? null)
  const countNumber = Number(count)
  const countValid = Number.isInteger(countNumber) && countNumber >= 1 && countNumber <= max
  const failure = cardError?.id === setupId ? cardError.message : ''
  // Generation cannot be cancelled server-side, so keep the dialog open while it runs.
  const closeSetup = () => { if (!generatingId) { setSetupId(null); setCardError(null) } }

  useEffect(() => {
    if (!setupId) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeSetup() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="min-h-screen p-8 md:p-12" style={{ background: '#EFF0F4' }}>
      <div className="flex items-center justify-between mb-10">
        <div>
          <h1 className="text-3xl font-extrabold" style={{ color: '#11358B' }}>Your Study Materials</h1>
          <p className="text-sm mt-1" style={{ color: 'rgba(17,53,139,0.5)' }}>{documents.length} documents · RAG knowledge graph active</p>
        </div>
        <label className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm ${uploading ? 'cursor-wait opacity-70' : 'cursor-pointer'}`} style={{ background: '#C7EF66', color: '#11358B' }}>
          {uploading && <span className="w-4 h-4 rounded-full border-2 animate-spin" style={{ borderColor: '#11358B', borderTopColor: 'transparent' }} aria-hidden="true" />}
          {uploading ? 'Uploading…' : 'Upload PDF'}
          <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="hidden" disabled={Boolean(uploading)} onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void upload(file)
            event.target.value = ''
          }} />
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
        {documents.map((document) => {
          return (
            <div key={document.id} className="rounded-3xl p-6 flex flex-col transition-transform hover:-translate-y-1" style={{ background: '#11358B', boxShadow: '0 8px 28px rgba(17,53,139,0.16)' }}>
              <div className="flex items-start justify-between mb-6">
                <div className="w-11 h-11 rounded-2xl flex items-center justify-center text-sm font-bold" style={{ background: '#6192FC', color: 'white' }}>PDF</div>
                <span className="text-xs font-bold uppercase" style={{ color: document.status === 'ready' ? '#C7EF66' : document.status === 'failed' ? '#ff9b91' : '#D7E6FF' }}>{document.status}</span>
              </div>
              <h3 className="text-xl font-bold leading-snug break-words" style={{ color: '#EFF0F4' }}>{document.original_name}</h3>
              <p className="text-sm mt-3 flex-1" style={{ color: 'rgba(239,240,244,0.72)' }}>
                {document.page_count ? `${document.page_count} pages · ` : ''}{(document.file_size / 1024 / 1024).toFixed(1)} MB
              </p>
              {document.status === 'failed' && <p className="text-xs mt-3" style={{ color: '#ff9b91' }}>{document.error_message ?? 'Processing failed.'}</p>}

              <div className="flex gap-2 mt-7">
                  <button disabled={document.status !== 'ready' || deletingId === document.id || Boolean(generatingId)} onClick={() => openSetup(document)} className="flex-1 text-center py-3 rounded-xl font-bold text-sm disabled:opacity-50" style={{ background: '#C7EF66', color: '#11358B' }}>
                    Generate interview
                  </button>
                  <button disabled={deletingId === document.id} onClick={() => setConfirmDelete(document)} aria-label="Delete PDF and questions" title="Delete PDF and questions" className="w-11 shrink-0 flex items-center justify-center rounded-xl disabled:opacity-50" style={{ color: '#ff9b91', background: 'rgba(255,155,145,0.12)' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
                  </button>
                </div>
            </div>
          )
        })}
      </div>
      {!documents.length && <button onClick={() => inputRef.current?.click()} className="w-full rounded-3xl py-14 mt-8" style={{ border: '2px dashed rgba(97,146,252,0.5)', color: '#11358B' }}>Drop a PDF here or click to browse</button>}

      {confirmDelete && (
        <Dialog title="Delete document?" onClose={deletingId ? undefined : () => setConfirmDelete(null)}>
          <p className="text-sm break-words" style={{ color: 'rgba(239,240,244,0.75)' }}>&ldquo;{confirmDelete.original_name}&rdquo; and its generated questions will be deleted. This cannot be undone.</p>
          <div className="flex justify-end gap-3 mt-6">
            <button type="button" autoFocus disabled={Boolean(deletingId)} onClick={() => setConfirmDelete(null)} className="px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50" style={{ background: 'rgba(239,240,244,0.12)', color: '#EFF0F4' }}>Cancel</button>
            <button type="button" disabled={Boolean(deletingId)} onClick={() => void remove(confirmDelete)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-70" style={{ background: '#ff6b5e', color: 'white' }}>
              {deletingId && <span className="w-4 h-4 rounded-full border-2 animate-spin" style={{ borderColor: 'white', borderTopColor: 'transparent' }} aria-hidden="true" />}
              {deletingId ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Dialog>
      )}

      {error && (
        <Dialog title={error.includes('already uploaded') ? 'Already Exists' : error.startsWith('Only PDF') ? 'Invalid File Type' : error.startsWith('PDF files must') ? 'File Too Large' : 'Something went wrong'} onClose={() => setError('')}>
          <p className="text-sm break-words" style={{ color: 'rgba(239,240,244,0.75)' }}>{error}</p>
          <div className="flex justify-center mt-6">
            <button type="button" autoFocus onClick={() => setError('')} className="px-6 py-2.5 rounded-xl font-bold text-sm" style={{ background: '#C7EF66', color: '#11358B' }}>OK</button>
          </div>
        </Dialog>
      )}

      {uploading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <section role="alertdialog" aria-modal="true" aria-busy="true" aria-labelledby="upload-title" className="w-full max-w-sm rounded-3xl p-8 text-center" style={{ background: '#11358B', boxShadow: '0 20px 60px rgba(17,53,139,0.35)' }}>
            <span className="block w-14 h-14 mx-auto rounded-full border-4 animate-spin" style={{ borderColor: 'rgba(199,239,102,0.25)', borderTopColor: '#C7EF66' }} aria-hidden="true" />
            <h2 id="upload-title" className="text-xl font-bold mt-6 flex items-end justify-center gap-1" style={{ color: '#EFF0F4' }}>
              Uploading
              {[0, 150, 300].map((delay) => <span key={delay} className="w-1.5 h-1.5 mb-1.5 rounded-full animate-bounce" style={{ background: '#C7EF66', animationDelay: `${delay}ms` }} aria-hidden="true" />)}
            </h2>
            <p className="text-sm mt-2 break-words" style={{ color: 'rgba(239,240,244,0.65)' }}>{uploading}</p>
            <p role="status" aria-live="polite" className="text-sm font-semibold mt-5" style={{ color: '#C7EF66' }}>Please wait while we read and index your PDF.</p>
          </section>
        </div>
      )}

      {setupDocument && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onClick={closeSetup}>
          <section role="dialog" aria-modal="true" aria-labelledby="setup-title" className="w-full max-w-md rounded-3xl p-6" style={{ background: '#11358B', boxShadow: '0 20px 60px rgba(17,53,139,0.35)' }} onClick={(event) => event.stopPropagation()}>
            <h2 id="setup-title" className="text-xl font-bold" style={{ color: '#EFF0F4' }}>Generate interview</h2>
            <p className="text-sm mt-1 mb-5 break-words" style={{ color: 'rgba(239,240,244,0.65)' }}>{setupDocument.original_name}</p>
            {generatingId ? (
              <div role="status" aria-live="polite" className="flex items-center gap-3 py-2" style={{ color: '#EFF0F4' }}>
                <span className="w-5 h-5 shrink-0 rounded-full border-2 animate-spin" style={{ borderColor: '#C7EF66', borderTopColor: 'transparent' }} aria-hidden="true" />
                <p className="text-sm">Generating {countNumber} question{countNumber === 1 ? '' : 's'}… {elapsed}s<br /><span style={{ color: 'rgba(239,240,244,0.65)' }}>Usually takes about a minute.</span></p>
              </div>
            ) : (
              <>
                <p className="text-sm font-bold" style={{ color: '#EFF0F4' }} id="count-label">Number of questions</p>
                <div className="flex flex-wrap gap-2 mt-2" role="group" aria-labelledby="count-label">
                  {COUNT_CHOICES.filter((choice) => choice <= max).map((choice) => (
                    <button key={choice} type="button" aria-pressed={countNumber === choice} onClick={() => setCount(String(choice))} className="px-3 py-1.5 rounded-lg text-sm font-bold" style={countNumber === choice ? { background: '#C7EF66', color: '#11358B' } : { background: 'rgba(239,240,244,0.12)', color: '#EFF0F4' }}>{choice}</button>
                  ))}
                  <input type="number" min={1} max={max} value={count} onChange={(event) => setCount(event.target.value)} aria-label="Custom number of questions" className="w-20 px-3 py-1.5 rounded-lg text-sm" style={{ background: '#EFF0F4', color: '#11358B' }} />
                </div>
                <label className="block text-sm font-bold mt-4" style={{ color: '#EFF0F4' }}>
                  Difficulty
                  <select value={difficulty} onChange={(event) => setDifficulty(event.target.value)} className="block w-full mt-2 px-3 py-2 rounded-lg text-sm font-normal" style={{ background: '#EFF0F4', color: '#11358B' }}>
                    {DIFFICULTIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <p className="text-xs mt-3" style={{ color: countValid ? 'rgba(239,240,244,0.65)' : '#ff9b91' }}>
                  {countValid ? `Up to ${max} questions for this PDF${setupDocument.page_count ? ` (${setupDocument.page_count} pages)` : ''}. Usually takes about a minute.` : `Choose between 1 and ${max} questions.`}
                </p>
                {failure && <p role="alert" className="text-xs mt-3 rounded-lg p-3" style={{ background: 'rgba(255,155,145,0.14)', color: '#ffb4ab' }}>{failure}</p>}
                <div className="flex gap-2 mt-5">
                  <button type="button" disabled={!countValid} onClick={() => void generate(setupDocument)} className="flex-1 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50" style={{ background: '#C7EF66', color: '#11358B' }}>{failure ? 'Try again' : 'Generate'}</button>
                  <button type="button" onClick={closeSetup} className="px-4 py-2.5 rounded-xl font-bold text-sm" style={{ background: 'rgba(239,240,244,0.12)', color: '#EFF0F4' }}>Cancel</button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

