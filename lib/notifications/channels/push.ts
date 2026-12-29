import webpush from 'web-push'
import { supabaseServer } from '@/lib/supabase/server'
import { isPushEndpoint } from '../pushDevices'

// Spec 23 section 12: Web Push with VAPID. One send per device; a 404 or 410
// means the browser dropped the subscription, so it is revoked on the spot
// (AC27). Other failures count up and a device failing 10 times in a row is
// revoked too, so a broken endpoint doesn't cost a request forever.
//
// Env (Vercel): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
// (mailto: or https: contact for the push services). Generate the keys with
// `npx web-push generate-vapid-keys`. Without them push is "not configured"
// and deliveries are skipped, never failed.

const MAX_CONSECUTIVE_FAILURES = 10

export type PushMessage = { title: string; body?: string; url: string; tag: string }

export type PushDevice = { id: string; endpoint: string; p256dh: string; auth: string; failure_count: number }

export type PushSendResult =
  | { status: 'sent'; sent: number; revoked: number; failed: number }
  | { status: 'no_devices' }
  | { status: 'not_configured' }
  | { status: 'all_revoked'; revoked: number }
  | { status: 'failed'; retryable: boolean; error: string; revoked: number }

let configured: boolean | null = null

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null
}

export function pushConfigured(): boolean {
  if (configured !== null) return configured
  const pub = pushPublicKey()
  const priv = process.env.VAPID_PRIVATE_KEY?.trim()
  const subject = process.env.VAPID_SUBJECT?.trim()
  if (!pub || !priv || !subject) return (configured = false)
  try {
    webpush.setVapidDetails(subject, pub, priv)
    return (configured = true)
  } catch (err) {
    console.error('[push] VAPID details rejected', err instanceof Error ? err.message : err)
    return (configured = false)
  }
}

export async function activeDevices(userId: string): Promise<PushDevice[]> {
  const { data } = await supabaseServer
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, failure_count')
    .eq('user_id', userId)
    .is('revoked_at', null)
  return (data ?? []) as PushDevice[]
}

/** Users (of those given) with at least one active device. */
export async function usersWithDevices(userIds: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  const ids = [...new Set(userIds)]
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await supabaseServer
      .from('push_subscriptions')
      .select('user_id')
      .in('user_id', ids.slice(i, i + 300))
      .is('revoked_at', null)
    for (const r of data ?? []) out.add(r.user_id as string)
  }
  return out
}

export async function sendPush(args: { userId: string; message: PushMessage; urgent: boolean }): Promise<PushSendResult> {
  if (!pushConfigured()) return { status: 'not_configured' }
  const devices = await activeDevices(args.userId)
  if (!devices.length) return { status: 'no_devices' }

  const payload = JSON.stringify(args.message)
  const now = new Date().toISOString()
  let sent = 0
  let revoked = 0
  let failed = 0
  let retryable = false
  let lastError = ''

  await Promise.all(devices.map(async (d) => {
    // Registration already checks this; a row that fails it is never called.
    if (!isPushEndpoint(d.endpoint)) {
      revoked++
      await supabaseServer.from('push_subscriptions').update({ revoked_at: now, revoked_reason: 'admin' }).eq('id', d.id)
      return
    }
    try {
      await webpush.sendNotification(
        { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
        payload,
        // Urgent ones are kept by the push service for a day; the rest for
        // 12 hours, after which they are stale anyway.
        { TTL: args.urgent ? 86_400 : 43_200, urgency: args.urgent ? 'high' : 'normal', timeout: 10_000 },
      )
      sent++
      await supabaseServer.from('push_subscriptions').update({ last_success_at: now, failure_count: 0 }).eq('id', d.id)
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) {
        revoked++
        await supabaseServer.from('push_subscriptions').update({ revoked_at: now, revoked_reason: 'gone' }).eq('id', d.id)
        return
      }
      failed++
      lastError = `push ${code ?? 'network'}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300)
      // 429 and 5xx (and network errors) are worth retrying; 400, 403, 413 are not.
      if (!code || code === 429 || code >= 500) retryable = true
      const failures = d.failure_count + 1
      await supabaseServer
        .from('push_subscriptions')
        .update(failures >= MAX_CONSECUTIVE_FAILURES ? { failure_count: failures, revoked_at: now, revoked_reason: 'failing' } : { failure_count: failures })
        .eq('id', d.id)
    }
  }))

  if (sent) return { status: 'sent', sent, revoked, failed }
  if (revoked && !failed) return { status: 'all_revoked', revoked }
  return { status: 'failed', retryable, error: lastError || 'push failed', revoked }
}
