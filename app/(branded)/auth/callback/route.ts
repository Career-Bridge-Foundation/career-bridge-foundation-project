import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sanitizeNextPath } from '@/lib/auth/sanitizeNextPath'
import { roleLandingPath } from '@/lib/auth/roleLanding'
import {
  RECOVERY_COOKIE,
  UPDATE_PASSWORD_PATH,
  recoveryCookieOptions,
  updatePasswordPath,
} from '@/lib/auth/passwordRecovery'

function getOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')
  if (forwardedHost) {
    const proto = request.headers.get('x-forwarded-proto') ?? 'https'
    return `${proto}://${forwardedHost}`
  }
  return request.nextUrl.origin
}

async function roleBasedRedirect(
  userId: string,
  origin: string,
  explicitNext: string,
): Promise<string> {
  // If the caller supplied a real destination, honour it
  if (explicitNext !== '/') return `${origin}${explicitNext}`
  return `${origin}${await roleLandingPath(userId)}`
}

/**
 * A password-recovery sign-in must end on /auth/update-password, never on the
 * normal landing page — otherwise the user is signed in but never asked for a
 * new password. Recovery is recognised two ways:
 *   - token_hash links (our Send Email hook): type === 'recovery'
 *   - PKCE ?code= links (Supabase's default email, if the hook is off): the
 *     reset form puts /auth/update-password in `next`, since the code exchange
 *     itself doesn't say what kind of link it was.
 */
function recoveryRedirect(origin: string, next: string): NextResponse {
  const path = next.startsWith(UPDATE_PASSWORD_PATH) ? next : updatePasswordPath(next)
  const res = NextResponse.redirect(`${origin}${path}`)
  res.cookies.set(RECOVERY_COOKIE, '1', recoveryCookieOptions())
  return res
}

export async function GET(request: NextRequest) {
  const origin = getOrigin(request)
  const { searchParams } = request.nextUrl
  const code       = searchParams.get('code')
  const token_hash = searchParams.get('token_hash')
  const type       = searchParams.get('type') as 'email' | 'recovery' | 'signup' | 'magiclink' | 'email_change' | null
  const next       = sanitizeNextPath(searchParams.get('next'))
  const isRecovery = type === 'recovery' || next.startsWith(UPDATE_PASSWORD_PATH)

  const supabase = await createClient()

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error && data.user) {
      if (isRecovery) return recoveryRedirect(origin, next)
      const dest = await roleBasedRedirect(data.user.id, origin, next)
      return NextResponse.redirect(dest)
    }
    const msg = error?.message ?? 'auth_error'
    return NextResponse.redirect(`${origin}/auth/login?error=${encodeURIComponent(msg)}`)
  }

  if (token_hash && type) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash, type })
    if (!error && data.user) {
      if (isRecovery) return recoveryRedirect(origin, next)
      const dest = await roleBasedRedirect(data.user.id, origin, next)
      return NextResponse.redirect(dest)
    }
    const msg = error?.message ?? 'auth_error'
    return NextResponse.redirect(`${origin}/auth/login?error=${encodeURIComponent(msg)}`)
  }

  return NextResponse.redirect(`${origin}/auth/login?error=missing_code`)
}
