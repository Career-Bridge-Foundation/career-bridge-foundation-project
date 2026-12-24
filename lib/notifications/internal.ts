import { NextResponse } from 'next/server'
import { verifyDispatch } from './signatures'

/**
 * Checks a pg_cron call to an /api/internal/notifications/* route.
 * x-dispatch-signature = hex HMAC-SHA256 of "<timestamp>.<raw body>" with
 * NOTIFICATIONS_DISPATCH_SECRET; x-dispatch-timestamp within 5 minutes.
 * Returns a response to send back if the call is refused, else null.
 */
export async function refuseUnsignedInternal(request: Request, tag: string): Promise<NextResponse | null> {
  const secret = process.env.NOTIFICATIONS_DISPATCH_SECRET
  if (!secret) {
    console.error(`[${tag}] NOTIFICATIONS_DISPATCH_SECRET is not set`)
    return NextResponse.json({ error: 'not configured' }, { status: 500 })
  }
  const body = await request.text()
  const ok = verifyDispatch({
    timestamp: request.headers.get('x-dispatch-timestamp'),
    signature: request.headers.get('x-dispatch-signature'),
    body,
    secret,
  })
  return ok ? null : NextResponse.json({ error: 'invalid signature' }, { status: 401 })
}
