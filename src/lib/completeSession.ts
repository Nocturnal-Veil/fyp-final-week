import type { createAdminClient } from './supabase-admin'
import { verifyAnswers } from './verification'

// Completes the session once every question (follow-ups included) is answered and evaluated.
// Safe to call repeatedly: it only acts while the session is still in progress.
export async function tryCompleteSession(admin: ReturnType<typeof createAdminClient>, sessionId: string) {
  const { data: session, error: sessionError } = await admin
    .from('interview_sessions')
    .select('id, question_ids, status')
    .eq('id', sessionId)
    .single()
  if (sessionError) throw sessionError
  if (session.status !== 'in_progress') return { completed: session.status === 'completed', overallScore: null }

  const { data: answers, error: answersError } = await admin
    .from('session_answers')
    .select('id, question_id, answer_text, correctness_score, overall_score, evaluation_status')
    .eq('session_id', sessionId)
  if (answersError) throw answersError
  if (answers.length < session.question_ids.length || answers.some((answer) => answer.evaluation_status === 'pending')) {
    return { completed: false, overallScore: null }
  }

  const { data: questions, error: questionsError } = await admin
    .from('interview_session_questions')
    .select('id, parent_question_id')
    .eq('session_id', session.id)
    .in('id', session.question_ids)
  if (questionsError) throw questionsError
  const parentById = new Map(questions.map((question) => [question.id, question.parent_question_id as string | null]))

  const { results, sessionScore } = verifyAnswers(answers.map((answer) => ({
    questionId: answer.question_id,
    parentQuestionId: parentById.get(answer.question_id) ?? null,
    answerText: answer.answer_text,
    correctnessScore: Number(answer.correctness_score),
    overallScore: Number(answer.overall_score ?? answer.correctness_score),
  })))
  const answerIdByQuestion = new Map(answers.map((answer) => [answer.question_id, answer.id]))
  for (const result of results.filter((item) => item.verdict)) {
    const { error } = await admin
      .from('session_answers')
      .update({ verdict: result.verdict, recovered_score: result.recoveredScore })
      .eq('id', answerIdByQuestion.get(result.questionId))
    if (error) throw error
  }

  const { error: completeError } = await admin.from('interview_sessions').update({
    status: 'completed',
    completed_at: new Date().toISOString(),
    overall_score: sessionScore,
    llm_status: answers.some((answer) => answer.evaluation_status === 'fallback') ? 'fallback' : 'completed',
  }).eq('id', sessionId).eq('status', 'in_progress')
  if (completeError) throw completeError
  return { completed: true, overallScore: sessionScore }
}
