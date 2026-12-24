import { NextResponse } from 'next/server'
import { runReminders } from '@/lib/notifications/reminders'
import { runPartnerSweep } from '@/lib/notifications/partnerOps'
import { refuseUnsignedInternal } from '@/lib/notifications/internal'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * POST /api/internal/notifications/reminders — hourly, from pg_cron
 * (schedule in supabase/migrations/20261224_002_notifications_scheduler.sql).
 * Signed like the dispatch sweep. Safe to call more often: every send is
 * deduped.
 *
 *   1. Candidate reminders: unused credits, stalled simulations (AC19).
 *   2. Partner operations: expiring invites, links and codes, allocation and
 *      seat thresholds, and the Monday programme summary (section 7.3).
 *
 * The two halves run independently: one failing doesn't stop the other.
 */
export async function POST(request: Request) {
  const refused = await refuseUnsignedInternal(request, 'reminders')
  if (refused) return refused

  const startedAt = Date.now()
  const [reminders, partners] = await Promise.allSettled([runReminders(), runPartnerSweep()])
  if (reminders.status === 'rejected') console.error('[reminders] candidate reminders failed', reminders.reason)
  if (partners.status === 'rejected') console.error('[reminders] partner sweep failed', partners.reason)

  const body = {
    reminders: reminders.status === 'fulfilled' ? reminders.value : { error: 'failed' },
    partners: partners.status === 'fulfilled' ? partners.value : { error: 'failed' },
    ms: Date.now() - startedAt,
  }
  const failed = reminders.status === 'rejected' && partners.status === 'rejected'
  return NextResponse.json(body, { status: failed ? 500 : 200 })
}
