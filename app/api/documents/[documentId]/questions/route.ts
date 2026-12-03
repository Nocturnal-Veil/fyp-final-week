import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/api-auth'
import { badRequest, routeError } from '@/lib/route-response'
import { generateDocumentQuestions } from '@/lib/generateQuestions'
import { createAdminClient } from '@/lib/supabase-admin'
import { maxQuestionsForPages } from '@/lib/documentQuestions'

export const runtime = 'nodejs'

type Context = { params: Promise<{ documentId: string }> }

export async function POST(request: NextRequest, { params }: Context) {
  try {
    const user = await requireUser()
    const { documentId } = await params
    const body = await request.json() as Record<string, unknown>
    const count = typeof body.count === 'number' && Number.isInteger(body.count) ? body.count : 8
    const difficulty = typeof body.difficulty === 'string' ? body.difficulty : 'mixed'
    if (!['mixed', 'beginner', 'intermediate', 'advanced'].includes(difficulty)) return badRequest('Choose a valid difficulty.')
    const { data: document, error: documentError } = await createAdminClient().from('documents')
      .select('page_count').eq('id', documentId).eq('user_id', user.id).maybeSingle()
    if (documentError) throw documentError
    if (!document) return badRequest('Document not found.')
    const max = maxQuestionsForPages(document.page_count)
    if (count < 1 || count > max) return badRequest(`Choose between 1 and ${max} questions for this PDF.`)
    return NextResponse.json(await generateDocumentQuestions(user.id, documentId, count, difficulty))
  } catch (error) {
    return routeError(error)
  }
}
