import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { badRequest, routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'
import { getQuestionBank, normalizeBankQuestion, readQuestionBank } from '@/lib/questionBanks'

export async function GET() {
  try {
    const user = await requireUser()
    const admin = createAdminClient()
    const { data: sessions, error } = await admin
      .from('interview_sessions')
      .select('id, topic_id, document_id, source_bank, status, overall_score, started_at, completed_at, question_ids')
      .eq('user_id', user.id)
      .order('started_at', { ascending: false })
    if (error) throw error

    const topicIds = [...new Set((sessions ?? []).map((session) => session.topic_id))]
    const { data: topics, error: topicsError } = topicIds.length
      ? await admin.from('topics').select('id, name').in('id', topicIds)
      : { data: [], error: null }
    if (topicsError) throw topicsError
    const topicNames = new Map((topics ?? []).map((topic) => [topic.id, topic.name]))

    const allQuestionIds = [...new Set((sessions ?? []).flatMap((session) => session.question_ids))]
    const { data: sessionQuestions, error: questionsError } = allQuestionIds.length
      ? await admin.from('interview_session_questions')
        .select('id, source_question_id, parent_question_id, session_id, category')
        .in('id', allQuestionIds)
      : { data: [], error: null }
    if (questionsError) throw questionsError
    const questionsBySession = new Map<string, typeof sessionQuestions>()
    for (const question of sessionQuestions ?? []) {
      questionsBySession.set(question.session_id, [...(questionsBySession.get(question.session_id) ?? []), question])
    }

    // Answer counts drive the resume progress bar on Home, so only unfinished sessions need them.
    const openIds = (sessions ?? []).filter((session) => session.status !== 'completed').map((session) => session.id)
    const { data: openAnswers, error: answersError } = openIds.length
      ? await admin.from('session_answers').select('session_id, question_id').in('session_id', openIds)
      : { data: [], error: null }
    if (answersError) throw answersError

    return NextResponse.json({
      sessions: (sessions ?? []).map((session) => {
        const questions = questionsBySession.get(session.id) ?? []
        const questionsById = new Map(questions.map((question) => [question.id, question]))
        const originalQuestionIds = session.question_ids.flatMap((id: string) => {
          const question = questionsById.get(id)
          return question && !question.parent_question_id
            ? [question.source_question_id ?? question.id]
            : []
        })
        const categories = [...new Map(questions
          .filter((question) => !question.parent_question_id)
          .map((question) => question.category?.trim())
          .filter((category): category is string => Boolean(category))
          .map((category) => [category.toLocaleLowerCase(), category])).values()]
        return {
          ...session,
          question_ids: originalQuestionIds,
          topicName: topicNames.get(session.topic_id) ?? 'Unknown topic',
          questionCount: originalQuestionIds.length,
          // Follow-up answers are excluded so the count matches questionCount.
          answeredCount: (openAnswers ?? []).filter((answer) => answer.session_id === session.id && questionsById.get(answer.question_id) && !questionsById.get(answer.question_id)?.parent_question_id).length,
          categories: categories.length ? categories : [topicNames.get(session.topic_id) ?? 'Unknown topic'],
        }
      }),
    })
  } catch (error) {
    return routeError(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser()
    const body = await request.json() as {
      topicId?: string
      bankSlug?: string
      documentId?: string
      questionIds?: string[]
      difficulty?: string
      questionCount?: number
    }
    let topicId = body.topicId
    let sourceBankSlug: string | null = null
    let selectedQuestions: Array<{
      sourceQuestionId: string
      prompt: string
      referenceAnswer: string
      difficulty: string
      category: string | null
      concepts: unknown
      evaluationCriteria: string | null
      counterquestionText: string | null
      followupExpectedConcepts: string[]
      maxCounterquestions: number
      documentId: string | null
    }> = []

    if (body.bankSlug) {
      const bank = getQuestionBank(body.bankSlug)
      if (!bank) return badRequest('Choose a valid question bank.')
      const result = await readQuestionBank(createAdminClient(), bank.slug)
      topicId = result.topicId
      sourceBankSlug = bank.slug
      selectedQuestions = result.questions.map((question) => ({
        ...question,
        documentId: null,
      }))
    }

    if (!topicId || (body.bankSlug && body.documentId)) {
      return badRequest('Choose one valid topic or question bank to start a session.')
    }
    const difficulty = body.difficulty ?? 'mixed'
    if (!['mixed', 'beginner', 'intermediate', 'advanced'].includes(difficulty)) {
      return badRequest('Choose a valid difficulty.')
    }
    const requestedCount = body.questionCount ?? (body.questionIds?.length || 8)
    if (!Number.isInteger(requestedCount) || requestedCount < 1) {
      return badRequest('Enter a whole number of questions greater than zero.')
    }

    const admin = createAdminClient()
    if (!sourceBankSlug) {
      let query = admin.from('questions')
        .select('id, topic_id, document_id, difficulty, prompt, reference_answer, concepts, category, evaluation_criteria, counterquestion_text, followup_expected_concepts, max_counterquestions')
        .eq('topic_id', topicId).eq('is_active', true).is('parent_question_id', null)
      // Without a document only admin-bank questions qualify, never another user's PDF questions.
      if (!body.documentId) query = query.is('document_id', null)
      if (difficulty !== 'mixed') query = query.eq('difficulty', difficulty)
      if (body.questionIds?.length) query = query.in('id', body.questionIds)
      const { data, error } = await query
      if (error) throw error
      if (body.documentId) {
        const { data: document, error: documentError } = await admin.from('documents')
          .select('id').eq('id', body.documentId).eq('user_id', user.id).maybeSingle()
        if (documentError) throw documentError
        if (!document || (data ?? []).some((question) => question.document_id !== body.documentId)) {
          return badRequest('The selected document questions are invalid.')
        }
      }
      selectedQuestions = (data ?? []).flatMap((row) => {
        const question = normalizeBankQuestion(row as Record<string, unknown>)
        return question ? [{ ...question, documentId: body.documentId ?? null }] : []
      })
    }

    selectedQuestions = selectedQuestions.filter((question) =>
      (difficulty === 'mixed' || question.difficulty === difficulty) &&
      (!body.questionIds?.length || body.questionIds.includes(question.sourceQuestionId)),
    )
    if (!selectedQuestions.length) {
      return badRequest('No active questions match this topic and difficulty. Choose another difficulty or topic.')
    }
    if (requestedCount > selectedQuestions.length) {
      return badRequest(`Only ${selectedQuestions.length} question${selectedQuestions.length === 1 ? '' : 's'} are available for this topic and difficulty.`)
    }
    if (body.questionIds?.length && new Set(body.questionIds).size !== selectedQuestions.length) {
      return badRequest('The selected interview questions are invalid.')
    }

    for (let index = selectedQuestions.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1))
      ;[selectedQuestions[index], selectedQuestions[swapIndex]] = [selectedQuestions[swapIndex], selectedQuestions[index]]
    }
    const chosenQuestions = selectedQuestions.slice(0, requestedCount)
    const questionIds = chosenQuestions.map(() => crypto.randomUUID())
    const { data: session, error: sessionError } = await admin
      .from('interview_sessions')
      .insert({
        user_id: user.id,
        topic_id: topicId,
        document_id: body.documentId ?? null,
        source_bank: sourceBankSlug,
        question_ids: questionIds,
      })
      .select('id')
      .single()
    if (sessionError) throw sessionError

    const { error: questionsError } = await admin.from('interview_session_questions').insert(chosenQuestions.map((question, index) => ({
      id: questionIds[index],
      session_id: session.id,
      source_bank: sourceBankSlug,
      source_question_id: question.sourceQuestionId,
      topic_id: topicId,
      document_id: question.documentId,
      difficulty: question.difficulty,
      prompt: question.prompt,
      reference_answer: question.referenceAnswer,
      concepts: question.concepts,
      category: question.category,
      evaluation_criteria: question.evaluationCriteria,
      counterquestion_text: question.counterquestionText,
      followup_expected_concepts: question.followupExpectedConcepts,
      max_counterquestions: question.maxCounterquestions,
    })))
    if (questionsError) {
      const { error: cleanupError } = await admin.from('interview_sessions').delete().eq('id', session.id)
      if (cleanupError) {
        throw new Error(`Could not save interview questions (${questionsError.message}) or clean up the new session (${cleanupError.message}).`)
      }
      throw questionsError
    }
    return NextResponse.json({ session }, { status: 201 })
  } catch (error) {
    return routeError(error)
  }
}
