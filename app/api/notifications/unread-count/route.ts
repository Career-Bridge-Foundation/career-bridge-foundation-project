import { NextResponse, type NextRequest } from 'next/server'
import { supabaseServer } from '@/lib/supabase/server'
import { hashEmail } from '@/lib/notifications/suppression'
import { safeTimeZone } from '@/lib/notifications/time'
import { checkNewSignIn, deviceHash } from '@/lib/notifications/security'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DEVICE_COOKIE = 'cb_device_seen'

/**
 * GET /api/notifications/unread-count — the bell's count, used on load and
 * as the 60-second fallback when Realtime is down (Spec 23 section 10.2).
 * Also reports whether the user's address is hard-bouncing, so the app can
 * show the "update your email" banner (section 9.3.2, AC6).
 *
 * ?tz=<IANA zone>: the browser's timezone, sent on the first call of a page
 * load. Stored only when profiles.timezone is empty (Slice 3), so a zone the
 * person set never gets overwritten by a laptop on holiday.
 *
 * The same first call checks for a new sign-in (Spec 23 AC25): password
 * sign-in happens in the browser, so the first page load after it is the
 * first time the server sees the device. A one-day cookie holding the device
 * hash skips the check on later page loads.
 */
export async function GET(req: NextRequest) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session

  const tz = req.nextUrl.searchParams.get('tz')
  if (tz && tz.length <= 64 && safeTimeZone(tz) === tz) {
    const { error: tzErr } = await supabaseServer
      .from('profiles')
      .update({ timezone: tz })
      .eq('id', session.userId)
      .is('timezone', null)
    if (tzErr) console.error('[unread-count] timezone capture failed', tzErr.message)
  }

  let checkedDevice: string | null = null
  if (tz !== null) {
    const userAgent = req.headers.get('user-agent')
    const country = req.headers.get('x-vercel-ip-country')
    const hash = deviceHash(userAgent, country)
    if (req.cookies.get(DEVICE_COOKIE)?.value !== `${session.userId.slice(0, 8)}.${hash.slice(0, 16)}`) {
      checkedDevice = await checkNewSignIn({ userId: session.userId, userAgent, country })
    }
  }

  const [{ count, error }, bouncing] = await Promise.all([
    session.supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', session.userId)
      .is('read_at', null)
      .is('archived_at', null)
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`),
    session.email
      ? supabaseServer
          .from('email_suppressions')
          .select('id', { count: 'exact', head: true })
          .eq('email_hash', hashEmail(session.email))
          .eq('reason', 'hard_bounce')
          .is('lifted_at', null)
      : Promise.resolve({ count: 0 }),
  ])
  if (error) return NextResponse.json({ error: 'could not count notifications' }, { status: 500 })

  const res = NextResponse.json(
    { unread: count ?? 0, emailBouncing: (bouncing.count ?? 0) > 0 },
    { headers: { 'cache-control': 'no-store' } },
  )
  if (checkedDevice) {
    res.cookies.set(DEVICE_COOKIE, `${session.userId.slice(0, 8)}.${checkedDevice.slice(0, 16)}`, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 86_400,
    })
  }
  return res
}
