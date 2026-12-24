import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sanitizeNextPath } from '@/lib/auth/sanitizeNextPath'
import { roleLandingPath } from '@/lib/auth/roleLanding'
import { notifyPasswordChanged } from '@/lib/notifications/security'
import {
  MIN_PASSWORD_LENGTH,
  RECOVERY_COOKIE,
  UPDATE_PASSWORD_PATH,
  recoveryCookieOptions,
} from '@/lib/auth/passwordRecovery'

/**
 * POST /api/auth/update-password — final step of the reset-password flow.
 * Body: { password: string, next?: string }
 *
 * Requires BOTH a session (minted by /auth/callback from the recovery link)
 * and the short-lived recovery cookie the callback set alongside it. On
 * success the cookie is cleared and the response says where to go next:
 * the original `next`, otherwise the user's normal landing page.
 */
export async function POST(request: NextRequest) {
  if (request.cookies.get(RECOVERY_COOKIE)?.value !== '1') {
    return NextResponse.json(
      { error: 'Your reset link has expired. Please request a new one.', code: 'recovery_expired' },
      { status: 403 },
    )
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json(
      { error: 'Your reset link has expired. Please request a new one.', code: 'recovery_expired' },
      { status: 401 },
    )
  }

  let body: { password?: unknown; next?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const password = typeof body.password === 'string' ? body.password : ''
  if (password.length < MIN_PASSWORD_LENGTH) {
    return NextResponse.json(
      { error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` },
      { status: 400 },
    )
  }

  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    // e.g. "New password should be different from the old password." or a
    // project-level password strength rule — safe and useful to show as-is.
    return NextResponse.json({ error: error.message }, { status: 400 })
  }

  // Spec 23 7.6. Shares a 5-minute dedupe key with the Supabase security
  // notice hook, so one reset never sends two notices.
  await notifyPasswordChanged(user.id)

  let next = sanitizeNextPath(typeof body.next === 'string' ? body.next : null)
  if (next.startsWith(UPDATE_PASSWORD_PATH)) next = '/' // never loop back here
  const redirectTo = next !== '/' ? next : await roleLandingPath(user.id)

  const res = NextResponse.json({ success: true, redirectTo })
  res.cookies.set(RECOVERY_COOKIE, '', recoveryCookieOptions(0))
  return res
}
