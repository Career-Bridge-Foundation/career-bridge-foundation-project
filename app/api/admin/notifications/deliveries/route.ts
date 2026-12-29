import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const STATUSES = ['queued', 'scheduled', 'sending', 'sent', 'delivered', 'delayed', 'bounced', 'complained', 'failed', 'suppressed', 'skipped']

/**
 * GET /api/admin/notifications/deliveries — the delivery log (Spec 23 16.1).
 *   ?userId=  ?email=  ?event=  ?status=  ?before=<ISO created_at>  ?limit=1..100
 * Shows recipient, event, status and timestamps, never content (13.2.3):
 * render_params are not returned. ?email matches deliveries to people
 * without accounts, plus any user whose user_roles row has that address.
 */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const userId = sp.get('userId')
  const email = sp.get('email')?.trim().toLowerCase()
  const event = sp.get('event')
  const status = sp.get('status')
  const before = sp.get('before')
  const limit = Math.min(100, Math.max(1, Number(sp.get('limit')) || 50))

  if (email && !/^[^\s,()"'\\]+@[^\s,()"'\\]+$/.test(email)) return NextResponse.json({ error: 'invalid email' }, { status: 400 })
  if (userId && !/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: 'invalid userId' }, { status: 400 })
  if (status && !STATUSES.includes(status)) return NextResponse.json({ error: 'unknown status' }, { status: 400 })
  if (before && Number.isNaN(Date.parse(before))) return NextResponse.json({ error: 'invalid cursor' }, { status: 400 })

  let q = supabaseServer
    .from('notification_deliveries')
    .select('id, event_id, recipient_user_id, recipient_email, partner_id, channel, event_key, category, mandatory, retryable, status, attempt_count, next_attempt_at, provider_message_id, sender_domain, last_error, scheduled_for, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(limit + 1)

  if (userId) q = q.eq('recipient_user_id', userId)
  if (email) {
    const { data: roleRows } = await supabaseServer.from('user_roles').select('user_id').ilike('email', email)
    const ids = (roleRows ?? []).map((r) => r.user_id as string)
    q = ids.length
      ? q.or(`recipient_email.ilike.${email},recipient_user_id.in.(${ids.join(',')})`)
      : q.ilike('recipient_email', email)
  }
  if (event) q = q.eq('event_key', event)
  if (status) q = q.eq('status', status)
  if (before) q = q.lt('created_at', before)

  const { data, error } = await q
  if (error) {
    console.error('[admin/notifications/deliveries]', error.message)
    return NextResponse.json({ error: 'could not load deliveries' }, { status: 500 })
  }
  const rows = data ?? []
  const items = rows.slice(0, limit)
  return NextResponse.json({ items, nextCursor: rows.length > limit ? items[items.length - 1].created_at : null })
}
