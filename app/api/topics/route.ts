import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'
import { GENERATED_TOPIC_DESCRIPTION } from '@/lib/adminData'
import { QUESTION_BANKS, getQuestionBank, readQuestionBank } from '@/lib/questionBanks'

export async function GET(request: NextRequest) {
  try {
    await requireUser()
    const topicId = request.nextUrl.searchParams.get('topicId')
    const bankSlug = request.nextUrl.searchParams.get('bankSlug')
    const difficulty = request.nextUrl.searchParams.get('difficulty') ?? 'mixed'
    if ((topicId || bankSlug) && !['mixed', 'beginner', 'intermediate', 'advanced'].includes(difficulty)) {
      return NextResponse.json({ error: 'Choose a valid difficulty.' }, { status: 400 })
    }

    const admin = createAdminClient()
    let selectedBank = getQuestionBank(bankSlug)
    if (topicId && !selectedBank) {
      const { data: topic, error } = await admin.from('topics').select('name').eq('id', topicId).maybeSingle()
      if (error) throw error
      selectedBank = QUESTION_BANKS.find((bank) => bank.name.toLowerCase() === topic?.name.toLowerCase()) ?? null
    }
    if (bankSlug && !selectedBank) return NextResponse.json({ error: 'Choose a valid question bank.' }, { status: 400 })
    if (selectedBank) {
      const { questions } = await readQuestionBank(admin, selectedBank.slug)
      const count = difficulty === 'mixed'
        ? questions.length
        : questions.filter((question) => question.difficulty === difficulty).length
      return NextResponse.json({ count })
    }
    if (topicId) {
      // Admin-created bank: active questions that are not PDF-generated and not follow-ups.
      let query = admin.from('questions').select('id', { count: 'exact', head: true })
        .eq('topic_id', topicId).eq('is_active', true).is('document_id', null).is('parent_question_id', null)
      if (difficulty !== 'mixed') query = query.eq('difficulty', difficulty)
      const { count, error } = await query
      if (error) throw error
      return NextResponse.json({ count: count ?? 0 })
    }

    const bankCards = QUESTION_BANKS.map((bank) => ({
      id: `bank:${bank.slug}`,
      name: bank.name,
      description: bank.description,
      bankSlug: bank.slug,
    }))
    const [{ data: topics, error: topicsError }, { data: questions, error: questionsError }] = await Promise.all([
      admin.from('topics').select('id, name, description').order('name'),
      admin.from('questions').select('topic_id').eq('is_active', true).is('document_id', null).is('parent_question_id', null),
    ])
    if (topicsError) throw topicsError
    if (questionsError) throw questionsError
    const withQuestions = new Set((questions ?? []).map((question) => question.topic_id))
    const builtInNames = new Set(QUESTION_BANKS.map((bank) => bank.name.toLowerCase()))
    const adminCards = (topics ?? [])
      .filter((topic) => withQuestions.has(topic.id) && topic.description !== GENERATED_TOPIC_DESCRIPTION && !builtInNames.has(topic.name.toLowerCase()))
      .map((topic) => ({ id: topic.id, name: topic.name, description: topic.description }))
    return NextResponse.json({ topics: [...bankCards, ...adminCards] })
  } catch (error) {
    return routeError(error)
  }
}
