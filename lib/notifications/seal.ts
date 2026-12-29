import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

// Encrypts the few render parameters that are live secrets (invite and
// redemption links carry a raw token whose database copy is only a hash).
// The delivery row keeps the ciphertext so the sweep can retry the email;
// reading the table alone never reveals a usable link.
//
// AES-256-GCM, key = SHA-256 of NOTIFICATIONS_SEAL_KEY.
// Format: base64url(iv[12] | tag[16] | ciphertext).
// Without the env var nothing is stored: the secret is passed in memory for
// the first send only, and the delivery is marked not retryable.

function key(): Buffer | null {
  const raw = process.env.NOTIFICATIONS_SEAL_KEY
  return raw ? createHash('sha256').update(raw).digest() : null
}

export function canSeal(): boolean {
  return key() !== null
}

export function seal(value: Record<string, unknown>): string | null {
  const k = key()
  if (!k) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', k, iv)
  const ct = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url')
}

export function unseal(sealed: string): Record<string, unknown> {
  const k = key()
  if (!k) throw new Error('NOTIFICATIONS_SEAL_KEY is not set')
  const buf = Buffer.from(sealed, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', k, buf.subarray(0, 12))
  decipher.setAuthTag(buf.subarray(12, 28))
  const pt = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()])
  return JSON.parse(pt.toString('utf8')) as Record<string, unknown>
}

/** Stable short hash for dedupe keys built from secrets (never store the secret itself). */
export function dedupeHash(...parts: (string | null | undefined)[]): string {
  return createHash('sha256').update(parts.map((p) => p ?? '').join('|')).digest('hex').slice(0, 32)
}
