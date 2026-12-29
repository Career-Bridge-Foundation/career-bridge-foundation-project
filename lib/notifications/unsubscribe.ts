import { createHmac, timingSafeEqual } from 'crypto'
import { neutralAppUrl } from './brand'
import { hashEmail } from './suppression'

// Spec 23 section 8.3: one-click unsubscribe tokens. HMAC-signed over the
// recipient, category and issue date, with no expiry, so old emails keep
// working. The recipient is a user ID, or a hash of the address for people
// without accounts (the address itself is never put in a link).
//
// Format: v1.<base64url(JSON {r, c, d})>.<base64url(HMAC-SHA256)>
//   r = "u:<user uuid>" or "e:<sha256 of address>"
//   c = category key
//   d = issue date (YYYY-MM-DD)

export type UnsubscribeRecipient = { kind: 'user'; userId: string } | { kind: 'email'; emailHash: string }
export type UnsubscribeClaims = { recipient: UnsubscribeRecipient; category: string; issued: string }

function secret(): string {
  const s = process.env.UNSUBSCRIBE_SIGNING_SECRET
  if (!s) throw new Error('UNSUBSCRIBE_SIGNING_SECRET is not set')
  return s
}

const b64url = (buf: Buffer) => buf.toString('base64url')

function sign(body: string): string {
  return b64url(createHmac('sha256', secret()).update(`v1.${body}`).digest())
}

export function createUnsubscribeToken(args: {
  userId?: string | null
  email?: string | null
  category: string
  /** Defaults to now. Pass the delivery's created_at so retries match. */
  issuedAt?: string
}): string {
  const r = args.userId ? `u:${args.userId}` : args.email ? `e:${hashEmail(args.email)}` : null
  if (!r) throw new Error('createUnsubscribeToken: userId or email required')
  const d = (args.issuedAt ? new Date(args.issuedAt) : new Date()).toISOString().slice(0, 10)
  const body = b64url(Buffer.from(JSON.stringify({ r, c: args.category, d })))
  return `v1.${body}.${sign(body)}`
}

export function verifyUnsubscribeToken(token: string | null | undefined): UnsubscribeClaims | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  const [, body, sig] = parts
  try {
    const expected = Buffer.from(sign(body), 'base64url')
    const got = Buffer.from(sig, 'base64url')
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { r?: string; c?: string; d?: string }
    if (typeof claims.r !== 'string' || typeof claims.c !== 'string' || typeof claims.d !== 'string') return null
    const recipient: UnsubscribeRecipient | null = claims.r.startsWith('u:')
      ? { kind: 'user', userId: claims.r.slice(2) }
      : claims.r.startsWith('e:')
        ? { kind: 'email', emailHash: claims.r.slice(2) }
        : null
    if (!recipient) return null
    return { recipient, category: claims.c, issued: claims.d }
  } catch {
    return null
  }
}

/** The footer link: a page that unsubscribes in one click, no login. */
export function unsubscribePageUrl(token: string): string {
  return `${neutralAppUrl()}/unsubscribe?token=${encodeURIComponent(token)}`
}

/** The List-Unsubscribe target: RFC 8058 one-click POST endpoint. */
export function unsubscribeApiUrl(token: string): string {
  return `${neutralAppUrl()}/api/unsubscribe?token=${encodeURIComponent(token)}`
}
