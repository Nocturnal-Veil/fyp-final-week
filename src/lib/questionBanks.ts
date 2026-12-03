import type { SupabaseClient } from '@supabase/supabase-js'
import { parseConcepts, type Concept } from './scoring'

export const QUESTION_BANKS = [
  { slug: 'devops', table: 'devops_questions', name: 'DevOps', description: 'Cloud infrastructure, containers, automation, networking, and reliable operations.' },
  { slug: 'web_dev', table: 'webdev_questions', name: 'Web Developer', description: 'Frontend fundamentals, browser behavior, accessibility, and application security.' },
  { slug: 'ai_engineer', table: 'aiengineer_questions', name: 'AI Engineer', description: 'Machine learning, embeddings, RAG, evaluation, reliability, and responsible AI.' },
  { slug: 'system_design', table: 'systemdesign_questions', name: 'System Design', description: 'Scalability, reliability, storage, messaging, and distributed system trade-offs.' },
  { slug: 'qa_engineer', table: 'qaengineer_questions', name: 'QA Engineer', description: 'Test design, automation, API quality, release risk, and test data.' },
] as const

export type QuestionBankSlug = typeof QUESTION_BANKS[number]['slug']

export function getQuestionBank(slug: unknown) {
  return QUESTION_BANKS.find((bank) => bank.slug === slug) ?? null
}

export function parseFollowUpExpectedConcepts(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((part): part is string => typeof part === 'string')
      .map((part) => part.trim()).filter(Boolean)
  }
  if (typeof value !== 'string' || !value.trim()) return []

  const trimmed = value.trim()
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.filter((part): part is string => typeof part === 'string')
          .map((part) => part.trim()).filter(Boolean)
      }
    } catch {
      // Fall back to the source-table delimiter format below.
    }
  }

  return trimmed.split(/[;,|]/).map((part) => part.trim()).filter(Boolean)
}

export type BankQuestion = {
  sourceQuestionId: string
  prompt: string
  referenceAnswer: string
  difficulty: string
  category: string | null
  concepts: Concept[]
  evaluationCriteria: string | null
  counterquestionText: string | null
  followupExpectedConcepts: string[]
  maxCounterquestions: number
  isActive: boolean
}

function parseBankConcepts(value: unknown): Concept[] {
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === 'string')) {
      return value
        .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        .map((name) => ({ name: name.trim(), keywords: [], weight: 1 }))
    }
    return parseConcepts(value)
  }
  if (typeof value !== 'string' || !value.trim()) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return parseBankConcepts(parsed)
  } catch {
    // Legacy CSV imports store concepts as a delimited string.
  }
  return value.split(/[|;,]/).map((name) => name.trim()).filter(Boolean)
    .map((name) => ({ name, keywords: [], weight: 1 }))
}

export function normalizeBankQuestion(value: Record<string, unknown>): BankQuestion | null {
  const sourceId = value.id
  const promptValue = typeof value.prompt === 'string' ? value.prompt : value.question
  const answerValue = typeof value.reference_answer === 'string'
    ? value.reference_answer
    : typeof value.referenceAnswer === 'string' ? value.referenceAnswer : value.answer
  const prompt = typeof promptValue === 'string' ? promptValue.trim() : ''
  const referenceAnswer = typeof answerValue === 'string' ? answerValue.trim() : ''
  const requestedDifficulty = typeof value.difficulty === 'string' ? value.difficulty.toLowerCase().trim() : ''
  const difficulty = requestedDifficulty === 'hard' ? 'advanced'
    : requestedDifficulty === 'medium' ? 'intermediate'
      : requestedDifficulty === 'easy' ? 'beginner' : requestedDifficulty
  if (sourceId === null || sourceId === undefined || !prompt || !referenceAnswer ||
    !['beginner', 'intermediate', 'advanced'].includes(difficulty)) return null

  const maxCounterquestions = Number(value.max_counterquestions ?? 1)
  return {
    sourceQuestionId: String(sourceId),
    prompt,
    referenceAnswer,
    difficulty,
    category: typeof value.category === 'string' ? value.category : null,
    concepts: parseBankConcepts(value.concepts),
    evaluationCriteria: typeof value.evaluation_criteria === 'string' ? value.evaluation_criteria : null,
    counterquestionText: typeof value.counterquestion_text === 'string'
      ? value.counterquestion_text
      : typeof value.counterquestion_prompt === 'string' ? value.counterquestion_prompt : null,
    followupExpectedConcepts: parseFollowUpExpectedConcepts(value.followup_expected_concepts),
    maxCounterquestions: Number.isInteger(maxCounterquestions) ? Math.max(0, maxCounterquestions) : 1,
    isActive: value.is_active !== false,
  }
}

export async function readQuestionBank(admin: SupabaseClient, slug: QuestionBankSlug) {
  const bank = getQuestionBank(slug)
  if (!bank) throw new Error('The selected question bank is not supported.')

  const { data, error } = await admin
    .from(bank.table)
    .select('*')
    .order('id', { ascending: true })
  if (error) {
    if (error.code === '42501') {
      throw new Error(`The server cannot read ${bank.table} yet. Apply migration 014_session_question_snapshots.sql in Supabase.`)
    }
    throw new Error(`Could not read ${bank.table}. Confirm that the table exists and is available in the public schema.`)
  }

  const questions = (data ?? [])
    .map((row) => normalizeBankQuestion(row as Record<string, unknown>))
    .filter((question): question is BankQuestion => question !== null && question.isActive)

  const { data: topic, error: topicError } = await admin
    .from('topics')
    .upsert({ name: bank.name, description: bank.description }, { onConflict: 'name', ignoreDuplicates: true })
    .select('id')
    .maybeSingle()
  if (topicError) throw new Error(`Could not prepare the ${bank.name} topic.`)
  let topicId = topic?.id
  if (!topicId) {
    const { data: existingTopic, error: findTopicError } = await admin
      .from('topics').select('id').eq('name', bank.name).single()
    if (findTopicError) throw new Error(`Could not find the ${bank.name} topic.`)
    topicId = existingTopic.id
  }

  return { bank, topicId: String(topicId), questions }
}
