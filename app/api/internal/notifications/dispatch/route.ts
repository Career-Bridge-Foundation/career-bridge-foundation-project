import { NextResponse } from 'next/server'
import { dispatchDeliveries } from '@/lib/notifications/dispatch'
import { checkDeliveryHealth } from '@/lib/notifications/ops'
import { verifyDispatch } from '@/lib/notifications/signatures'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * POST /api/internal/notifications/dispatch — the outbox sweep, called every
 * minute by Supabase pg_cron + pg_net (Spec 23 decision 4; schedule SQL at
 * the bottom of supabase/migrations/20261224_001_notifications_platform.sql).
 *
 * Signed: x-dispatch-signature = hex HMAC-SHA256 of "<timestamp>.<raw body>"
 * with NOTIFICATIONS_DISPATCH_SECRET; x-dispatch-timestamp within 5 minutes.
 */
export async function POST(request: Request) {
  const secret = process.env.NOTIFICATIONS_DISPATCH_SECRET
  if (!secret) {
    console.error('[dispatch] NOTIFICATIONS_DISPATCH_SECRET is not set')
    return NextResponse.json({ error: 'not configured' }, { status: 500 })
  }

  const body = await request.text()
  const ok = verifyDispatch({
    timestamp: request.headers.get('x-dispatch-timestamp'),
    signature: request.headers.get('x-dispatch-signature'),
    body,
    secret,
  })
  if (!ok) return NextResponse.json({ error: 'invalid signature' }, { status: 401 })

  const startedAt = Date.now()
  try {
    const outcomes = await dispatchDeliveries({ limit: 50 })
    const counts = outcomes.reduce<Record<string, number>>((acc, o) => {
      acc[o.status] = (acc[o.status] ?? 0) + 1
      return acc
    }, {})
    await checkDeliveryHealth().catch((err) => console.error('[dispatch] health check failed', err))
    return NextResponse.json({ claimed: outcomes.length, counts, ms: Date.now() - startedAt })
  } catch (err) {
    console.error('[dispatch] sweep failed', err)
    return NextResponse.json({ error: 'sweep failed' }, { status: 500 })
  }
}
