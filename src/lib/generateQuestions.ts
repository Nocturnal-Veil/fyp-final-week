import { createAdminClient } from '@/lib/supabase-admin'
import { evenlySpacedIndexes, quoteInExcerpts, reuseCount } from '@/lib/documentQuestions'
import { GENERATED_TOPIC_DESCRIPTION } from '@/lib/adminData'

type GeneratedConcept = { name: string; keywords: string[]; weight: number }
type GeneratedQuestion = {
  prompt: string
  difficulty: 'beginner' | 'intermediate' | 'advanced'
  topic: string
  referenceAnswer: string
  concepts: GeneratedConcept[]
}

class RetryableGenerationError extends Error {}

function parseQuestions(content: string, count: number, excerptText: string) {
  const cleaned = content.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
  const value = JSON.parse(cleaned) as { questions?: unknown }
  if (!Array.isArray(value.questions) || value.questions.length !== count) throw new Error('The model returned an incomplete question set.')
  const questions = value.questions.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const question = item as Record<string, unknown>
    const prompt = typeof question.prompt === 'string' ? question.prompt.trim() : ''
    const difficulty = question.difficulty
    const topic = typeof question.topic === 'string' ? question.topic.trim() : ''
    const referenceAnswer = typeof question.referenceAnswer === 'string' ? question.referenceAnswer.trim() : ''
    const rawFactors = Array.isArray(question.correctnessFactors) ? question.correctnessFactors : []
    const factors = rawFactors.flatMap((factor) => {
      if (!factor || typeof factor !== 'object') return []
      const value = factor as Record<string, unknown>
      const name = typeof value.name === 'string' ? value.name.trim() : ''
      const keywords = Array.isArray(value.keywords)
        ? value.keywords.filter((keyword): keyword is string => typeof keyword === 'string' && Boolean(keyword.trim())).map((keyword) => keyword.trim())
        : []
      return name && keywords.length
        ? [{ name: name.slice(0, 160), keywords: keywords.slice(0, 8).map((keyword) => keyword.slice(0, 160)) }]
        : []
    })
    if (!prompt || !topic || !referenceAnswer) return []
    // Drops questions the model did not base on a real sentence from the PDF.
    if (typeof question.sourceQuote !== 'string' || !quoteInExcerpts(question.sourceQuote, excerptText)) return []
    const normalizedDifficulty = ['beginner', 'intermediate', 'advanced'].includes(String(difficulty))
      ? difficulty as GeneratedQuestion['difficulty']
      : 'intermediate'
    if (!factors.length) return []
    return [{
      prompt: prompt.slice(0, 1000),
      difficulty: normalizedDifficulty,
      topic: topic.slice(0, 120),
      referenceAnswer: referenceAnswer.slice(0, 1600),
      concepts: factors.map((factor) => ({ ...factor, weight: 100 / factors.length })),
    }]
  })
  if (questions.length !== count) throw new Error('The model returned invalid interview questions.')
  return questions
}

export async function generateDocumentQuestions(userId: string, documentId: string, count: number, difficulty: string) {
  const admin = createAdminClient()
  const { data: document, error: documentError } = await admin.from('documents').select('id, user_id, original_name, status').eq('id', documentId).eq('user_id', userId).maybeSingle()
  if (documentError) throw documentError
  if (!document) throw new Error('Document not found.')
  if (document.status !== 'ready') throw new Error('Document is not ready for question generation.')

  const topicName = `${`Document: ${document.original_name}`.slice(0, 255)} (${documentId.slice(0, 8)})`
  // Topic names are unique, so regenerating from the same document reuses its topic.
  const { data: existingTopic, error: existingTopicError } = await admin.from('topics').select('id').eq('name', topicName).eq('created_by', userId).maybeSingle()
  if (existingTopicError) throw existingTopicError
  const { data: topic, error: topicError } = existingTopic
    ? { data: existingTopic, error: null }
    : await admin.from('topics').insert({ name: topicName, description: GENERATED_TOPIC_DESCRIPTION, created_by: userId }).select('id').single()
  if (topicError) throw topicError

  // Up to half of the interview reuses earlier questions from this PDF, picked at random.
  const poolQuery = admin.from('questions').select('id, prompt, difficulty, concepts')
    .eq('document_id', documentId).eq('topic_id', topic.id).eq('created_by', userId).eq('is_active', true)
  const { data: pool, error: poolError } = await poolQuery
  if (poolError) throw poolError
  const shuffledPool = [...(pool ?? [])]
  for (let index = shuffledPool.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    ;[shuffledPool[index], shuffledPool[swapIndex]] = [shuffledPool[swapIndex], shuffledPool[index]]
  }
  const reused = shuffledPool.slice(0, reuseCount(count, shuffledPool.length))
  const newCount = count - reused.length
  const avoidPrompts = shuffledPool.slice(0, 40).map((question) => question.prompt)

  // Sample sections evenly across the whole PDF instead of the top matches for one generic query.
  // shortcut: reads at most the first 1,000 chunk ids (Supabase's default row limit); page through them if PDFs get that large.
  const { data: chunkIds, error: chunkIdsError } = await admin.from('document_chunks').select('id')
    .eq('document_id', documentId).order('page_number').order('chunk_index')
  if (chunkIdsError) throw chunkIdsError
  if (!chunkIds?.length) throw new Error('No searchable content was found for this document.')
  const pickedIds = evenlySpacedIndexes(chunkIds.length, Math.min(24, Math.max(10, newCount * 2))).map((index) => chunkIds[index].id)
  const { data: chunks, error: chunksError } = await admin.from('document_chunks').select('page_number, chunk_index, chunk_text')
    .in('id', pickedIds).order('page_number').order('chunk_index')
  if (chunksError) throw chunksError

  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is missing.')
  const requestQuestions = async () => {
    const schema = {
      name: 'interview_questions',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['questions'],
        properties: {
          questions: {
            type: 'array',
            minItems: newCount,
            maxItems: newCount,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['sourceQuote', 'prompt', 'difficulty', 'topic', 'referenceAnswer', 'correctnessFactors'],
              properties: {
                sourceQuote: { type: 'string', maxLength: 300, description: 'One sentence copied word for word from one excerpt; the question and reference answer are based on it.' },
                prompt: { type: 'string', maxLength: 500 },
                difficulty: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
                topic: { type: 'string', maxLength: 120 },
                referenceAnswer: { type: 'string', maxLength: 600 },
                correctnessFactors: {
                  type: 'array',
                  minItems: 1,
                  maxItems: 2,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['name', 'keywords'],
                    properties: {
                      name: { type: 'string', maxLength: 120, description: '"<what is asked>: <correct answer>", e.g. "First capital: Karachi"' },
                      keywords: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', maxLength: 80 } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }
    const model = process.env.OPENROUTER_MODEL || 'baidu/ernie-5.5-flash-preview:free'
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        // OpenRouter tries these in order when a model errors or is rate-limited.
        models: [model, process.env.OPENROUTER_FALLBACK_MODEL].filter(Boolean),
        temperature: 0.2,
        max_tokens: Math.max(12000, newCount * 1500),
        reasoning: { exclude: true },
        provider: { require_parameters: true },
        response_format: { type: 'json_schema', json_schema: schema },
        messages: [
          {
            role: 'system',
            content: 'Create exactly the requested number of interview questions using only the supplied excerpts. For each question, first pick one informative sentence from an excerpt and copy it word for word into sourceQuote (no changes, no ellipsis); the question and reference answer must be about what that sentence says. Ask about a specific statement, explanation, process, cause, or comparison from the excerpt, not about a single word or name in isolation. The learner never sees the document, so never mention "the excerpt", "the passage", "the text", "the document" or "the author" in a question; give enough context in the question that it can be understood on its own, and make it need a one-to-three-sentence answer, not a one-word answer. The reference answer must only restate what the excerpt says. Use one or two objectively checkable answer factors per question, at most four short keywords per factor, and a reference answer under 600 characters. Do not add facts not present in the excerpts. Do not use the topic as a correctness factor unless it is itself the factual answer. Return the actual factual answer terms in correctnessFactors; do not omit or replace them with the topic. Name each factor as "<what is asked>: <correct answer>" so a learner reading it sees the right answer, e.g. "First capital: Karachi" or "Designer: Amir-uddin Kedwaii", never a bare label like "First capital". A factor and its keywords must never repeat a fact or words already stated in the question (if the question says "January 1942", that date cannot be a factor), because every answer would earn it for free; each factor must be something only a correct answer adds. Never repeat or closely rephrase any question listed in avoidQuestions. The server will distribute factor weights equally.',
          },
          { role: 'user', content: JSON.stringify({ count: newCount, difficulty, avoidQuestions: avoidPrompts, excerpts: chunks.map((chunk: { page_number: number; chunk_text: string }) => ({ page: chunk.page_number, text: chunk.chunk_text })) }) },
        ],
      }),
    })
    const payload = await response.json() as {
      choices?: Array<{ message?: { content?: string; refusal?: string | null }; finish_reason?: string }>
      error?: { message?: string }
    }
    if (!response.ok || payload.error?.message) throw new Error(`OpenRouter question generation failed: ${payload.error?.message || response.statusText}`)
    const content = payload.choices?.[0]?.message?.content
    if (!content) {
      const refusal = payload.choices?.[0]?.message?.refusal
      const finishReason = payload.choices?.[0]?.finish_reason
      throw new RetryableGenerationError(`OpenRouter returned no question content${refusal ? ` (${refusal})` : ''}${finishReason ? `; finish reason: ${finishReason}` : ''}.`)
    }
    try {
      return parseQuestions(content, newCount, chunks.map((chunk: { chunk_text: string }) => chunk.chunk_text).join('\n'))
    } catch (error) {
      throw new RetryableGenerationError(error instanceof Error ? error.message : 'The model returned invalid interview questions.')
    }
  }

  // Free models sometimes run out of output space or return a short set; one retry usually succeeds.
  let questions: GeneratedQuestion[]
  try {
    try {
      questions = await requestQuestions()
    } catch (error) {
      if (!(error instanceof RetryableGenerationError)) throw error
      console.warn('[generate] retrying question generation:', error.message)
      questions = await requestQuestions()
    }
  } catch (error) {
    // AI failed (after the retry, or with an API error): silently use earlier questions from this PDF,
    // even if there are fewer than asked. With no earlier questions the error reaches the user.
    if (!shuffledPool.length) throw error
    console.warn('[generate] AI failed, falling back to earlier questions:', error instanceof Error ? error.message : error)
    const fallback = shuffledPool.slice(0, count)
    return { topicId: topic.id, questions: fallback, reusedCount: fallback.length }
  }
  const { data: inserted, error: questionError } = await admin.from('questions').insert(questions.map((question) => ({
    topic_id: topic.id,
    document_id: documentId,
    difficulty: question.difficulty,
    prompt: question.prompt,
    reference_answer: question.referenceAnswer,
    concepts: question.concepts,
    created_by: userId,
  }))).select('id, prompt, difficulty, concepts')
  if (questionError) throw questionError
  return { topicId: topic.id, questions: [...reused, ...(inserted ?? [])], reusedCount: reused.length }
}
