import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const { searchParams } = url
  // Behind nginx, request.url is the internal 127.0.0.1:3000 address; use the public host instead.
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '')
  const origin = host ? `${proto}://${host}` : url.origin
  const code = searchParams.get('code')
  const requestedNext = searchParams.get('next')
  const next = requestedNext === '/dashboard/admin'
    ? '/dashboard/admin'
    : requestedNext === '/auth/update-password'
      ? '/auth/update-password'
      : '/auth/redirect'

  if (code) {
    const supabase = createClient(await cookies())
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      return NextResponse.redirect(new URL(next, origin))
    }
  }

  return NextResponse.redirect(`${origin}/login?error=confirmation_failed`)
}
