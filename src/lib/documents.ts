import { PDFParse } from 'pdf-parse'
import { WorkerMessageHandler } from 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import { createAdminClient } from '@/lib/supabase-admin'
import { createEmbeddings } from '@/lib/embeddings'

export const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024
const CHUNK_WORDS = 700
const OVERLAP_WORDS = 100

type PageText = { pageNumber: number; text: string }

export class DocumentInputError extends Error {}

let pdfWorkerConfigured = false

function configurePdfWorker() {
  if (pdfWorkerConfigured) return
  const runtime = globalThis as typeof globalThis & {
    pdfjsWorker?: { WorkerMessageHandler: unknown }
  }
  runtime.pdfjsWorker = { WorkerMessageHandler }
  pdfWorkerConfigured = true
}

export function validatePdf(file: File) {
  if (file.size <= 0 || file.size > MAX_DOCUMENT_SIZE) throw new DocumentInputError('PDF files must be between 1 byte and 10 MB.')
  if (file.type !== 'application/pdf') throw new DocumentInputError('Only PDF files are accepted.')
}

async function extractPages(bytes: Buffer): Promise<PageText[]> {
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') throw new DocumentInputError('The uploaded file is not a valid PDF.')
  configurePdfWorker()
  const parser = new PDFParse({
    data: bytes,
    disableFontFace: true,
    isOffscreenCanvasSupported: false,
    useWorkerFetch: false,
    useWasm: false,
    stopAtErrors: false,
  })
  try {
    let result: Awaited<ReturnType<PDFParse['getText']>>
    try {
      result = await parser.getText({ itemJoiner: ' ', pageJoiner: '' })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      console.error('[documents] PDF text extraction failed', {
        reason,
        stack: error instanceof Error ? error.stack : undefined,
        byteLength: bytes.length,
      })
      throw new DocumentInputError(`The PDF could not be read${reason ? `: ${reason}` : '.'}`)
    }
    const pages = result.pages.map((page) => ({
      pageNumber: page.num,
      text: page.text.replace(/\s+/g, ' ').trim(),
    })).filter((page) => page.text)
    if (!pages.length) throw new DocumentInputError('The PDF contains no extractable text.')
    return pages
  } finally {
    await parser.destroy()
  }
}

export function chunkPages(pages: PageText) {
  const words = pages.text.split(/\s+/)
  const chunks: Array<{ pageNumber: number; chunkIndex: number; text: string }> = []
  for (let start = 0, index = 0; start < words.length; index += 1) {
    const text = words.slice(start, start + CHUNK_WORDS).join(' ').trim()
    if (text) chunks.push({ pageNumber: pages.pageNumber, chunkIndex: index, text })
    if (start + CHUNK_WORDS >= words.length) break
    start += CHUNK_WORDS - OVERLAP_WORDS
  }
  return chunks
}

export async function ingestDocument(userId: string, file: File) {
  validatePdf(file)
  const admin = createAdminClient()
  // shortcut: same name + size counts as a duplicate; a renamed copy gets through. Upgrade to a content hash column if that matters.
  const { data: duplicate, error: duplicateError } = await admin.from('documents').select('id')
    .eq('user_id', userId).eq('original_name', file.name.slice(0, 255)).eq('file_size', file.size).neq('status', 'failed').limit(1).maybeSingle()
  if (duplicateError) throw duplicateError
  if (duplicate) throw new DocumentInputError(`"${file.name}" is already uploaded. Delete the existing copy first if you want to upload it again.`)
  const bytes = Buffer.from(await file.arrayBuffer())
  const pages = await extractPages(bytes)
  const chunks = pages.flatMap(chunkPages)
  const documentId = crypto.randomUUID()
  const storagePath = `${userId}/${documentId}.pdf`

  const { error: uploadError } = await admin.storage.from('documents').upload(storagePath, bytes, {
    contentType: 'application/pdf',
    upsert: false,
  })
  if (uploadError) throw uploadError

  const { data: document, error: documentError } = await admin.from('documents').insert({
    id: documentId,
    user_id: userId,
    original_name: file.name.slice(0, 255),
    storage_path: storagePath,
    file_size: file.size,
    page_count: pages.length,
  }).select('id, original_name, file_size, page_count, status, created_at').single()
  if (documentError) {
    await admin.storage.from('documents').remove([storagePath])
    throw documentError
  }

  try {
    const embeddings: number[][] = []
    for (let start = 0; start < chunks.length; start += 32) {
      embeddings.push(...await createEmbeddings(chunks.slice(start, start + 32).map((chunk) => chunk.text)))
    }
    const rows = chunks.map((chunk, index) => ({
      document_id: documentId,
      page_number: chunk.pageNumber,
      chunk_index: index,
      chunk_text: chunk.text,
      embedding: embeddings[index],
    }))
    const { error: chunkError } = await admin.from('document_chunks').insert(rows)
    if (chunkError) throw chunkError
    const { data: ready, error: readyError } = await admin.from('documents').update({ status: 'ready' }).eq('id', documentId).select('id, original_name, file_size, page_count, status, created_at').single()
    if (readyError) throw readyError
    return ready
  } catch (error) {
    await admin.from('documents').update({ status: 'failed', error_message: error instanceof Error ? error.message.slice(0, 500) : 'Document processing failed.' }).eq('id', documentId)
    throw error
  }
}

export async function listDocuments(userId: string) {
  const { data, error } = await createAdminClient().from('documents')
    .select('id, original_name, file_size, page_count, status, error_message, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function deleteDocument(userId: string, documentId: string) {
  const admin = createAdminClient()
  const { data: document, error: documentError } = await admin
    .from('documents')
    .select('id, storage_path')
    .eq('id', documentId)
    .eq('user_id', userId)
    .maybeSingle()
  if (documentError) throw documentError
  if (!document) throw new DocumentInputError('Document not found.')

  const { data: generatedQuestions, error: questionsError } = await admin
    .from('questions')
    .select('id, topic_id')
    .eq('document_id', documentId)
  if (questionsError) throw questionsError

  const questionIds = (generatedQuestions ?? []).map((question) => question.id)
  if (questionIds.length) {
    const { data: answeredQuestions, error: answeredQuestionsError } = await admin
      .from('session_answers')
      .select('question_id')
      .in('question_id', questionIds)
    if (answeredQuestionsError) throw answeredQuestionsError

    const answeredQuestionIds = new Set((answeredQuestions ?? []).map((answer) => answer.question_id))
    const preservedQuestionIds = questionIds.filter((questionId) => answeredQuestionIds.has(questionId))
    if (preservedQuestionIds.length) {
      const { error: detachError } = await admin
        .from('questions')
        // Inactive so the detached questions never surface as a curated bank for other learners.
        .update({ document_id: null, is_active: false })
        .in('id', preservedQuestionIds)
      if (detachError) throw detachError
    }
  }

  const { error: documentDeleteError } = await admin
    .from('documents')
    .delete()
    .eq('id', documentId)
    .eq('user_id', userId)
  if (documentDeleteError) throw documentDeleteError

  const { error: storageError } = await admin.storage.from('documents').remove([document.storage_path])
  if (storageError) throw storageError

  const topicIds = [...new Set((generatedQuestions ?? []).map((question) => question.topic_id))]
  if (topicIds.length) {
    const [{ data: remainingQuestions, error: remainingQuestionsError }, { data: referencedSessions, error: referencedSessionsError }] = await Promise.all([
      admin
      .from('questions')
      .select('topic_id')
        .in('topic_id', topicIds),
      admin
        .from('interview_sessions')
        .select('topic_id')
        .in('topic_id', topicIds),
    ])
    if (remainingQuestionsError) throw remainingQuestionsError
    if (referencedSessionsError) throw referencedSessionsError
    const remainingTopicIds = new Set((remainingQuestions ?? []).map((question) => question.topic_id))
    const referencedTopicIds = new Set((referencedSessions ?? []).map((session) => session.topic_id))
    const orphanedTopicIds = topicIds.filter((topicId) => !remainingTopicIds.has(topicId) && !referencedTopicIds.has(topicId))
    if (orphanedTopicIds.length) {
      const { error: topicDeleteError } = await admin.from('topics').delete().in('id', orphanedTopicIds)
      if (topicDeleteError) throw topicDeleteError
    }
  }
}
