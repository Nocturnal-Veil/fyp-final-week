import { createAdminClient } from './supabase-admin'
import { parseConcepts } from './scoring'
import { parseFollowUpExpectedConcepts } from './questionBanks'
import { FOLLOW_UP_THRESHOLD, MAX_FOLLOW_UPS } from './verification'

type AdminClient = ReturnType<typeof createAdminClient>

export type FollowUpQuestion = {
  prompt: string
  referenceAnswer: string
  concepts: Array<{ name: string; keywords: string[]; weight: number }>
}

function normalized(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Select the row's saved counterquestion when its expected rubric matches a gap. */
export function storedFollowUp(
  question: Record<string, unknown>,
  missingNames: string[],
  allowUnmappedGap = false,
): FollowUpQuestion | null {
  const prompt = typeof question.counterquestion_text === 'string' ? question.counterquestion_text.trim() : ''
  const expectedFromBank = parseFollowUpExpectedConcepts(question.followup_expected_concepts)
  if (!prompt || !missingNames.length) return null

  const expected = expectedFromBank.length ? expectedFromBank : missingNames
  const expectedTerms = expected.map(normalized).filter(Boolean)
  const missing = new Set(missingNames.map(normalized))
  const concepts = parseConcepts(question.concepts).filter((concept) => {
    if (!missing.has(normalized(concept.name))) return false
    return [concept.name, ...(concept.keywords ?? [])].some((alias) => {
      const term = normalized(alias)
      return term.length >= 3 && expectedTerms.some((target) =>
        target === term || (term.length >= 4 && target.includes(term)) || (target.length >= 4 && term.includes(target)),
      )
    })
  })

  if (!concepts.length && !allowUnmappedGap) return null
  const followUpConcepts = concepts.length
    ? concepts.map((concept) => ({ name: concept.name, keywords: concept.keywords ?? [], weight: concept.weight ?? 1 }))
    : expected.map((name) => ({ name, keywords: [], weight: 1 }))

  return {
    prompt,
    referenceAnswer: `A strong answer should cover: ${expected.join('; ')}.`,
    concepts: followUpConcepts,
  }
}

export function selectFollowUp(
  question: Record<string, unknown>,
  missingNames: string[],
  score: number,
  generatedFollowUp: FollowUpQuestion | null = null,
): FollowUpQuestion | null {
  if (score >= 100) return null

  const weakAnswer = score < FOLLOW_UP_THRESHOLD
  const savedFollowUp = storedFollowUp(question, missingNames, weakAnswer)
  if (savedFollowUp) return savedFollowUp
  return weakAnswer ? generatedFollowUp : null
}

type FollowUpParent = {
  id: string
  source_bank?: string | null
  topic_id: string
  document_id: string | null
  difficulty: string
  parent_question_id?: string | null
  max_counterquestions?: number | null
}

/** Add a follow-up atomically under the existing global and parent limits. */
export async function insertFollowUpForParent(
  admin: AdminClient,
  session: { id: string; question_ids: string[] },
  parent: FollowUpParent,
  followUp: FollowUpQuestion,
) {
  if (parent.parent_question_id) return false
  const parentCap = Math.max(0, Number(parent.max_counterquestions ?? 1))
  if (parentCap <= 0) return false

  const [{ count: totalCount, error: totalError }, { count: parentCount, error: parentError }] = await Promise.all([
    admin.from('interview_session_questions').select('id', { count: 'exact', head: true })
      .eq('session_id', session.id).not('parent_question_id', 'is', null),
    admin.from('interview_session_questions').select('id', { count: 'exact', head: true })
      .eq('session_id', session.id).eq('parent_question_id', parent.id),
  ])
  if (totalError) throw totalError
  if (parentError) throw parentError
  if ((totalCount ?? 0) >= MAX_FOLLOW_UPS || (parentCount ?? 0) >= parentCap) return false

  const { data: inserted, error: insertError } = await admin.from('interview_session_questions').insert({
    session_id: session.id,
    source_bank: parent.source_bank ?? null,
    source_question_id: null,
    topic_id: parent.topic_id,
    document_id: parent.document_id,
    parent_question_id: parent.id,
    difficulty: parent.difficulty === 'advanced' ? 'intermediate' : 'beginner',
    prompt: followUp.prompt,
    reference_answer: followUp.referenceAnswer,
    concepts: followUp.concepts,
    followup_expected_concepts: followUp.concepts.map((concept) => concept.name),
    max_counterquestions: 0,
  }).select('id').single()
  if (insertError) throw insertError

  const { data: added, error: addError } = await admin.rpc('insert_follow_up_session_question', {
    p_session_id: session.id,
    p_parent_question_id: parent.id,
    p_question_id: inserted.id,
    p_max_follow_ups: MAX_FOLLOW_UPS,
    p_max_parent_follow_ups: parentCap,
  })
  if (addError) {
    const { error: cleanupError } = await admin.from('interview_session_questions')
      .delete().eq('session_id', session.id).eq('id', inserted.id)
    if (cleanupError) {
      throw new Error(`Could not add the follow-up (${addError.message}) or clean it up (${cleanupError.message}).`)
    }
    throw addError
  }
  if (!added) {
    const { error: cleanupError } = await admin.from('interview_session_questions')
      .delete().eq('session_id', session.id).eq('id', inserted.id)
    if (cleanupError) throw cleanupError
    return false
  }
  return true
}
