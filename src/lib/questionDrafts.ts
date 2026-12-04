// Client-side shape of a question while an admin edits it, plus CSV/JSON import.
// Fields mirror the specialist bank tables (devops_questions, ...). A concept is one rubric item:
// a name (idea the answer must contain) plus keywords. The server weights every concept equally.
import { parseFollowUpExpectedConcepts } from './questionBanks'

export type ConceptDraft = { name: string; keywords: string }
export type QuestionDraft = {
  category: string
  competency: string
  difficulty: string
  prompt: string
  referenceAnswer: string
  evaluationCriteria: string
  counterquestionText: string
  followupExpectedConcepts: string
  maxCounterquestions: number
  concepts: ConceptDraft[]
}

const DIFFICULTIES = ['beginner', 'intermediate', 'advanced']
const DIFFICULTY_ALIASES: Record<string, string> = { easy: 'beginner', medium: 'intermediate', hard: 'advanced' }

export const emptyConcept = (): ConceptDraft => ({ name: '', keywords: '' })
export const emptyQuestion = (): QuestionDraft => ({
  category: '', competency: '', difficulty: 'intermediate', prompt: '', referenceAnswer: '',
  evaluationCriteria: '', counterquestionText: '', followupExpectedConcepts: '', maxCounterquestions: 1,
  concepts: [emptyConcept()],
})

const splitKeywords = (value: string) => value.split(',').map((part) => part.trim()).filter(Boolean)

export function toQuestionPayload(draft: QuestionDraft) {
  return {
    category: draft.category.trim(),
    competency: draft.competency.trim(),
    difficulty: draft.difficulty,
    prompt: draft.prompt.trim(),
    referenceAnswer: draft.referenceAnswer.trim(),
    evaluationCriteria: draft.evaluationCriteria.trim(),
    counterquestionText: draft.counterquestionText.trim(),
    followupExpectedConcepts: parseFollowUpExpectedConcepts(draft.followupExpectedConcepts),
    maxCounterquestions: draft.maxCounterquestions,
    concepts: draft.concepts
      .map((concept) => ({ name: concept.name.trim(), keywords: splitKeywords(concept.keywords) }))
      .filter((concept) => concept.name),
  }
}

type StoredConcept = { name: string; keywords?: string[] }
export type StoredQuestionRow = {
  category?: string | null
  competency?: string | null
  difficulty: string
  prompt: string
  reference_answer: string
  evaluation_criteria?: string | null
  counterquestion_text?: string | null
  followup_expected_concepts?: unknown
  max_counterquestions?: number | null
  concepts: StoredConcept[]
}

const toConceptDraft = (concept: StoredConcept): ConceptDraft => ({
  name: concept.name,
  keywords: (concept.keywords ?? []).join(', '),
})

export function fromStoredQuestion(question: StoredQuestionRow): QuestionDraft {
  return {
    category: question.category ?? '',
    competency: question.competency ?? '',
    difficulty: question.difficulty,
    prompt: question.prompt,
    referenceAnswer: question.reference_answer,
    evaluationCriteria: question.evaluation_criteria ?? '',
    counterquestionText: question.counterquestion_text ?? '',
    followupExpectedConcepts: parseFollowUpExpectedConcepts(question.followup_expected_concepts).join('; '),
    maxCounterquestions: question.max_counterquestions ?? 1,
    concepts: (question.concepts ?? []).map(toConceptDraft),
  }
}

// RFC 4180-style: quoted fields may contain commas, newlines and "" escapes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(field); field = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += char
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter((cells) => cells.some((cell) => cell.trim()))
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '')
// Accepts camelCase, snake_case or a lower-cased CSV header for the same field.
const pick = (item: Record<string, unknown>, ...keys: string[]) => keys.map((key) => text(item[key])).find(Boolean) ?? ''

// Concepts arrive as an array (JSON), a JSON string (bank table export) or a CSV cell:
// "name: keyword1, keyword2 | name2 | name3: keyword3"
function conceptDrafts(value: unknown): ConceptDraft[] {
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try { return conceptDrafts(JSON.parse(value)) } catch { throw new Error('the concepts JSON could not be read.') }
  }
  if (typeof value === 'string') {
    return value.split('|').map((part) => {
      const [name, keywords = ''] = part.split(':')
      return { name: name.trim(), keywords: splitKeywords(keywords).join(', ') }
    }).filter((concept) => concept.name)
  }
  if (!Array.isArray(value)) return []
  return value.map((concept) => {
    if (typeof concept === 'string') return { name: concept.trim(), keywords: '' }
    const item = (concept ?? {}) as Record<string, unknown>
    const keywords = Array.isArray(item.keywords) ? item.keywords.filter((keyword): keyword is string => typeof keyword === 'string') : []
    return toConceptDraft({ name: text(item.name), keywords })
  }).filter((concept) => concept.name)
}

function draftFrom(item: Record<string, unknown>, rowLabel: string): QuestionDraft {
  const rawDifficulty = pick(item, 'difficulty').toLowerCase() || 'intermediate'
  const difficulty = DIFFICULTY_ALIASES[rawDifficulty] ?? rawDifficulty
  const prompt = pick(item, 'prompt', 'question')
  const referenceAnswer = pick(item, 'referenceAnswer', 'reference_answer', 'referenceanswer', 'reference answer', 'answer')
  if (!DIFFICULTIES.includes(difficulty)) throw new Error(`${rowLabel}: difficulty must be beginner, intermediate or advanced.`)
  if (!prompt || !referenceAnswer) throw new Error(`${rowLabel}: question and reference answer are required.`)
  let concepts: ConceptDraft[]
  try { concepts = conceptDrafts(item.concepts) } catch (error) { throw new Error(`${rowLabel}: ${(error as Error).message}`) }
  if (!concepts.length) throw new Error(`${rowLabel}: add at least one concept.`)
  const maxText = pick(item, 'maxCounterquestions', 'max_counterquestions')
  const maxCounterquestions = maxText ? Number(maxText) : 1
  if (!Number.isInteger(maxCounterquestions) || maxCounterquestions < 0 || maxCounterquestions > 3) {
    throw new Error(`${rowLabel}: max_counterquestions must be a whole number from 0 to 3.`)
  }
  const followUps = item.followupExpectedConcepts ?? item.followup_expected_concepts
  return {
    category: pick(item, 'category'),
    competency: pick(item, 'competency'),
    difficulty,
    prompt,
    referenceAnswer,
    evaluationCriteria: pick(item, 'evaluationCriteria', 'evaluation_criteria'),
    counterquestionText: pick(item, 'counterquestionText', 'counterquestion_text'),
    followupExpectedConcepts: parseFollowUpExpectedConcepts(followUps).join('; '),
    maxCounterquestions,
    concepts,
  }
}

export function parseQuestionFile(fileName: string, content: string): QuestionDraft[] {
  let items: Record<string, unknown>[]
  if (fileName.toLowerCase().endsWith('.json')) {
    let parsed: unknown
    try { parsed = JSON.parse(content) } catch { throw new Error('The JSON file could not be read.') }
    const list = Array.isArray(parsed) ? parsed : (parsed as { questions?: unknown })?.questions
    if (!Array.isArray(list)) throw new Error('JSON must be an array of questions or { "questions": [...] }.')
    items = list.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
  } else {
    const [header, ...rows] = parseCsv(content)
    const columns = (header ?? []).map((column) => column.trim().toLowerCase())
    if (!columns.includes('prompt') && !columns.includes('question')) throw new Error('CSV needs a header row: difficulty,prompt,reference_answer,concepts')
    items = rows.map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index] ?? ''])))
  }
  if (!items.length) throw new Error('The file has no questions.')
  return items.map((item, index) => draftFrom(item, `Question ${index + 1}`))
}
