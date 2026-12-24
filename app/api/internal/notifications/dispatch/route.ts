import { NextResponse } from 'next/server'
import { dispatchDeliveries } from '@/lib/notifications/dispatch'
import { runAnnouncementSweep } from '@/lib/notifications/announcements'
import { checkDeliveryHealth } from '@/lib/notifications/ops'
import { refuseUnsignedInternal } from '@/lib/notifications/internal'
import { supabaseServer } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * POST /api/internal/notifications/dispatch — the outbox sweep, called every
 * minute by Supabase pg_cron + pg_net (Spec 23 decision 4; schedule SQL at
 * the bottom of supabase/migrations/20261224_002_notifications_scheduler.sql).
 *
 * Signed: x-dispatch-signature = hex HMAC-SHA256 of "<timestamp>.<raw body>"
 * with NOTIFICATIONS_DISPATCH_SECRET; x-dispatch-timestamp within 5 minutes.
 */
export async function POST(request: Request) {
  const refused = await refuseUnsignedInternal(request, 'dispatch')
  if (refused) return refused

  const startedAt = Date.now()
  try {
    // Spec 23 11.4: scheduled announcements go live (and are fanned out)
    // first, so their emails are claimed by this same sweep.
    const announcements = await runAnnouncementSweep().catch((err) => {
      console.error('[dispatch] announcement sweep failed', err)
      return null
    })
    const outcomes = await dispatchDeliveries({ limit: 50 })
    const counts = outcomes.reduce<Record<string, number>>((acc, o) => {
      acc[o.status] = (acc[o.status] ?? 0) + 1
      return acc
    }, {})
    await checkDeliveryHealth().catch((err) => console.error('[dispatch] health check failed', err))
    // Heartbeat for the stall check (AC20): notifications_check_dispatcher_stall()
    // alerts ops if this hasn't been stamped for 10 minutes.
    const { error: hbErr } = await supabaseServer
      .from('notification_dispatch_heartbeat')
      .upsert({ id: 1, last_success_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    if (hbErr) console.error('[dispatch] heartbeat failed', hbErr.message)
    return NextResponse.json({ claimed: outcomes.length, counts, announcements, ms: Date.now() - startedAt })
  } catch (err) {
    console.error('[dispatch] sweep failed', err)
    return NextResponse.json({ error: 'sweep failed' }, { status: 500 })
  }
}
