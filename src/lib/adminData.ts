import { parseFollowUpExpectedConcepts } from '@/lib/questionBanks'
import { type Concept, parseConcepts, uniqueConcepts } from '@/lib/scoring'
import { createAdminClient } from '@/lib/supabase-admin'

type AdminClient = ReturnType<typeof createAdminClient>

export const GENERATED_TOPIC_DESCRIPTION = 'Generated from an uploaded document.'
export const INACTIVE_DAYS = 60
export const ACTIVE_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

type QuestionInput = {
  category: string | null
  competency: string | null
  difficulty: string
  prompt: string
  reference_answer: string
  evaluation_criteria: string | null
  counterquestion_text: string | null
  followup_expected_concepts: string[]
  max_counterquestions: number
  concepts: Concept[]
}

// Same columns and rubric shape as the specialist bank tables (devops_questions, ...).
export function parseQuestionInput(value: unknown): { question: QuestionInput; error?: undefined } | { question?: undefined; error: string } {
  const body = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string).trim() : '')
  const prompt = text('prompt')
  const referenceAnswer = text('referenceAnswer')
  const difficulty = text('difficulty')
  // Equal weights, as in the built-in bank tables; only the ratio matters, so 1 each.
  const concepts = uniqueConcepts(parseConcepts(body.concepts)).map((concept) => ({ ...concept, weight: 1 }))
  const maxCounterquestions = body.maxCounterquestions === undefined || body.maxCounterquestions === '' ? 1 : Number(body.maxCounterquestions)
  if (!prompt || !referenceAnswer || !['beginner', 'intermediate', 'advanced'].includes(difficulty)) {
    return { error: 'Every question needs a difficulty, question text, and reference answer.' }
  }
  if (!concepts.length) return { error: 'Every question needs at least one concept.' }
  if (!Number.isInteger(maxCounterquestions) || maxCounterquestions < 0 || maxCounterquestions > 3) {
    return { error: 'Max follow-ups must be a whole number from 0 to 3.' }
  }
  return {
    question: {
      category: text('category') || null,
      competency: text('competency') || null,
      difficulty,
      prompt,
      reference_answer: referenceAnswer,
      evaluation_criteria: text('evaluationCriteria') || null,
      counterquestion_text: text('counterquestionText') || null,
      followup_expected_concepts: parseFollowUpExpectedConcepts(body.followupExpectedConcepts),
      max_counterquestions: maxCounterquestions,
      concepts,
    },
  }
}

// A bank is an admin topic: not generated from a PDF. Follow-ups and PDF questions are not bank questions.
export async function loadBanks(admin: AdminClient) {
  const [{ data: topics, error: topicsError }, { data: questions, error: questionsError }, { data: sessions, error: sessionsError }] = await Promise.all([
    admin.from('topics').select('id, name, description, created_at').order('name'),
    admin.from('questions').select('id, topic_id, difficulty, is_active, updated_at').is('document_id', null).is('parent_question_id', null),
    admin.from('interview_sessions').select('topic_id'),
  ])
  if (topicsError) throw topicsError
  if (questionsError) throw questionsError
  if (sessionsError) throw sessionsError
  const usedTopicIds = new Set((sessions ?? []).map((session) => session.topic_id))
  return (topics ?? [])
    .filter((topic) => topic.description !== GENERATED_TOPIC_DESCRIPTION)
    .map((topic) => {
      const bankQuestions = (questions ?? []).filter((question) => question.topic_id === topic.id)
      const active = bankQuestions.filter((question) => question.is_active)
      const difficulties = { beginner: 0, intermediate: 0, advanced: 0 } as Record<string, number>
      for (const question of active) difficulties[question.difficulty] = (difficulties[question.difficulty] ?? 0) + 1
      const updatedAt = bankQuestions.reduce((latest, question) => (question.updated_at > latest ? question.updated_at : latest), topic.created_at)
      return { id: topic.id, name: topic.name, description: topic.description, questionCount: active.length, difficulties, updatedAt, archived: active.length === 0 && bankQuestions.length > 0, usedInSessions: usedTopicIds.has(topic.id) }
    })
}

// Questions answered or placed in any session can't be hard-deleted (FK restrict / session history).
export async function questionsInUse(admin: AdminClient, questionIds: string[]) {
  if (!questionIds.length) return new Set<string>()
  const [{ data: answers, error: answersError }, { data: sessions, error: sessionsError }] = await Promise.all([
    admin.from('session_answers').select('question_id').in('question_id', questionIds),
    admin.from('interview_sessions').select('question_ids').overlaps('question_ids', questionIds),
  ])
  if (answersError) throw answersError
  if (sessionsError) throw sessionsError
  const wanted = new Set(questionIds)
  return new Set([
    ...(answers ?? []).map((answer) => answer.question_id as string),
    ...(sessions ?? []).flatMap((session) => (session.question_ids as string[]).filter((id) => wanted.has(id))),
  ])
}

// shortcut: loads every user, session and document into memory; move to SQL views past a few thousand users.
export async function loadUserActivity(admin: AdminClient) {
  const authUsers = []
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    authUsers.push(...data.users)
    if (data.users.length < 1000) break
  }
  const [{ data: profiles, error: profilesError }, { data: sessions, error: sessionsError }, { data: documents, error: documentsError }] = await Promise.all([
    admin.from('profiles').select('id, role, full_name'),
    admin.from('interview_sessions').select('user_id, started_at'),
    admin.from('documents').select('user_id'),
  ])
  if (profilesError) throw profilesError
  if (sessionsError) throw sessionsError
  if (documentsError) throw documentsError

  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]))
  const now = Date.now()
  return authUsers.map((user) => {
    const userSessions = (sessions ?? []).filter((session) => session.user_id === user.id)
    // Sign-in time alone misses users who stay logged in, so the latest interview counts too.
    const lastActive = [user.last_sign_in_at, user.created_at, ...userSessions.map((session) => session.started_at)]
      .filter((value): value is string => Boolean(value))
      .reduce((latest, value) => (value > latest ? value : latest), '')
    const idleDays = lastActive ? Math.floor((now - new Date(lastActive).getTime()) / DAY_MS) : Infinity
    return {
      id: user.id,
      email: user.email ?? '',
      name: profileById.get(user.id)?.full_name ?? '',
      role: (profileById.get(user.id)?.role ?? 'user') as 'user' | 'admin',
      createdAt: user.created_at,
      lastSignInAt: user.last_sign_in_at ?? null,
      lastActive,
      sessionCount: userSessions.length,
      documentCount: (documents ?? []).filter((document) => document.user_id === user.id).length,
      active: idleDays <= ACTIVE_DAYS,
      inactive: idleDays >= INACTIVE_DAYS,
    }
  })
}

// Order matters: sessions first (their answers block question deletes), then the auth user,
// whose cascade removes the profile, documents, chunks and PDF questions; Storage last.
export async function deleteUserAccount(admin: AdminClient, userId: string) {
  const [{ data: documents, error: documentsError }, { data: videoReports, error: videoReportsError }] = await Promise.all([
    admin.from('documents').select('storage_path').eq('user_id', userId),
    admin.from('interview_video_reports').select('storage_path').eq('user_id', userId),
  ])
  if (documentsError) throw documentsError
  if (videoReportsError) throw videoReportsError

  const { error: sessionsError } = await admin.from('interview_sessions').delete().eq('user_id', userId)
  if (sessionsError) throw sessionsError
  const { error: topicsError } = await admin.from('topics').delete().eq('created_by', userId).eq('description', GENERATED_TOPIC_DESCRIPTION)
  if (topicsError) throw topicsError
  const { error: userError } = await admin.auth.admin.deleteUser(userId)
  if (userError) throw userError

  const paths = (documents ?? []).map((document) => document.storage_path as string)
  if (paths.length) {
    const { error: storageError } = await admin.storage.from('documents').remove(paths)
    if (storageError) throw storageError
  }
  const videoPaths = (videoReports ?? []).map((report) => report.storage_path as string)
  if (videoPaths.length) {
    const { error: storageError } = await admin.storage.from('interview-video-reports').remove(videoPaths)
    if (storageError) throw storageError
  }
}
