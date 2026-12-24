import { NextResponse } from 'next/server'
import { supabaseServer } from '@/lib/supabase/server'
import { hashEmail } from '@/lib/notifications/suppression'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/notifications/unread-count — the bell's count, used on load and
 * as the 60-second fallback when Realtime is down (Spec 23 section 10.2).
 * Also reports whether the user's address is hard-bouncing, so the app can
 * show the "update your email" banner (section 9.3.2, AC6).
 */
export async function GET() {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session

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

  return NextResponse.json(
    { unread: count ?? 0, emailBouncing: (bouncing.count ?? 0) > 0 },
    { headers: { 'cache-control': 'no-store' } },
  )
}
