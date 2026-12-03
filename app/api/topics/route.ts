import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'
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
    if (topicId) return NextResponse.json({ count: 0 })

    const bankCards = QUESTION_BANKS.map((bank) => ({
      id: `bank:${bank.slug}`,
      name: bank.name,
      description: bank.description,
      bankSlug: bank.slug,
    }))
    return NextResponse.json({ topics: bankCards })
  } catch (error) {
    return routeError(error)
  }
}
