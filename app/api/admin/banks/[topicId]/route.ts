import { NextRequest, NextResponse } from 'next/server'
import { GENERATED_TOPIC_DESCRIPTION } from '@/lib/adminData'
import { requireAdmin } from '@/lib/api-auth'
import { badRequest, routeError } from '@/lib/route-response'
import { createAdminClient } from '@/lib/supabase-admin'

type Context = { params: Promise<{ topicId: string }> }

async function findBank(topicId: string) {
  const { data, error } = await createAdminClient().from('topics').select('id, name, description').eq('id', topicId).maybeSingle()
  if (error) throw error
  return data && data.description !== GENERATED_TOPIC_DESCRIPTION ? data : null
}

const notFound = () => NextResponse.json({ error: 'Question bank not found.' }, { status: 404 })

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    await requireAdmin()
    const { topicId } = await params
    const bank = await findBank(topicId)
    if (!bank) return notFound()
    const { data: questions, error } = await createAdminClient()
      .from('questions')
      .select('id, category, competency, difficulty, prompt, reference_answer, evaluation_criteria, counterquestion_text, followup_expected_concepts, max_counterquestions, concepts, is_active, created_at')
      .eq('topic_id', topicId)
      .is('document_id', null)
      .is('parent_question_id', null)
      .order('created_at')
    if (error) throw error
    return NextResponse.json({ bank, questions })
  } catch (error) {
    return routeError(error)
  }
}

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    await requireAdmin()
    const { topicId } = await params
    if (!await findBank(topicId)) return notFound()
    const body = await request.json() as Record<string, unknown>
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const description = typeof body.description === 'string' ? body.description.trim() : ''
    if (!name) return badRequest('Give the question bank a name.')
    const admin = createAdminClient()
    const { data: clash, error: clashError } = await admin.from('topics').select('id').ilike('name', name).neq('id', topicId).maybeSingle()
    if (clashError) throw clashError
    if (clash) return badRequest('A question bank with this name already exists.')
    const { error } = await admin.from('topics').update({ name, description: description || null }).eq('id', topicId)
    if (error) throw error
    return NextResponse.json({ updated: true })
  } catch (error) {
    return routeError(error)
  }
}

// A bank used in past sessions is archived (questions hidden) so learners' history keeps working.
export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    await requireAdmin()
    const { topicId } = await params
    if (!await findBank(topicId)) return notFound()
    const admin = createAdminClient()
    const { count, error: countError } = await admin.from('interview_sessions').select('id', { count: 'exact', head: true }).eq('topic_id', topicId)
    if (countError) throw countError
    const { error } = count
      ? await admin.from('questions').update({ is_active: false }).eq('topic_id', topicId)
      : await admin.from('topics').delete().eq('id', topicId)
    if (error) throw error
    return NextResponse.json({ archived: Boolean(count) })
  } catch (error) {
    return routeError(error)
  }
}
