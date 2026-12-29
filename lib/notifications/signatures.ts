import { createHmac, timingSafeEqual } from 'crypto'

// Signature checks for routes that machines call: the Supabase auth hook and
// Resend webhooks (both use the Standard Webhooks / Svix scheme), and the
// pg_cron dispatch sweep (HMAC over timestamp and body). Always verify the
// raw body before parsing it (Spec 23 section 13.5).

const TOLERANCE_SECONDS = 5 * 60

function timestampFresh(timestamp: string | null): boolean {
  const ts = Number(timestamp)
  return Number.isFinite(ts) && Math.abs(Date.now() / 1000 - ts) <= TOLERANCE_SECONDS
}

/**
 * Standard Webhooks / Svix: HMAC-SHA256 over "<id>.<timestamp>.<body>" with
 * the base64 secret (a "whsec_" prefix is stripped). The signature header
 * can carry several space-separated "v1,<base64>" values.
 */
export function verifyStandardWebhook(args: {
  payload: string
  id: string | null
  timestamp: string | null
  signatureHeader: string | null
  secret: string
}): { ok: true } | { ok: false; reason: 'missing_headers' | 'stale_timestamp' | 'bad_signature' } {
  const { payload, id, timestamp, signatureHeader, secret } = args
  if (!id || !timestamp || !signatureHeader) return { ok: false, reason: 'missing_headers' }
  if (!timestampFresh(timestamp)) return { ok: false, reason: 'stale_timestamp' }

  const secretBytes = Buffer.from(secret.replace(/^v1,/, '').replace(/^whsec_/, ''), 'base64')
  const expected = createHmac('sha256', secretBytes).update(`${id}.${timestamp}.${payload}`).digest()

  const ok = signatureHeader
    .split(' ')
    .map((part) => part.split(',')[1])
    .filter((v): v is string => Boolean(v))
    .some((candidate) => {
      try {
        const got = Buffer.from(candidate, 'base64')
        return got.length === expected.length && timingSafeEqual(got, expected)
      } catch {
        return false
      }
    })
  return ok ? { ok: true } : { ok: false, reason: 'bad_signature' }
}

/** pg_cron -> /api/internal/notifications/dispatch: hex HMAC-SHA256 of
 *  "<timestamp>.<body>" with NOTIFICATIONS_DISPATCH_SECRET. */
export function signDispatch(timestamp: string, body: string, secret: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
}

export function verifyDispatch(args: {
  timestamp: string | null
  signature: string | null
  body: string
  secret: string
}): boolean {
  const { timestamp, signature, body, secret } = args
  if (!timestamp || !signature || !timestampFresh(timestamp)) return false
  const expected = Buffer.from(signDispatch(timestamp, body, secret), 'hex')
  try {
    const got = Buffer.from(signature, 'hex')
    return got.length === expected.length && timingSafeEqual(got, expected)
  } catch {
    return false
  }
}
