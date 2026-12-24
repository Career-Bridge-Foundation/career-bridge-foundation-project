import { NextResponse } from 'next/server'
import { buildDueDigests } from '@/lib/notifications/digest'
import { refuseUnsignedInternal } from '@/lib/notifications/internal'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * POST /api/internal/notifications/digests — hourly, from pg_cron (schedule
 * in supabase/migrations/20261224_002_notifications_scheduler.sql). Folds
 * each person's due digest emails into one summary (Spec 23 AC22). Each
 * person's are due at their own 08:00 local, so an hourly run covers every
 * timezone. Signed like the dispatch sweep.
 */
export async function POST(request: Request) {
  const refused = await refuseUnsignedInternal(request, 'digests')
  if (refused) return refused

  const startedAt = Date.now()
  try {
    const result = await buildDueDigests()
    return NextResponse.json({ ...result, ms: Date.now() - startedAt })
  } catch (err) {
    console.error('[digests] run failed', err)
    return NextResponse.json({ error: 'digest run failed' }, { status: 500 })
  }
}
