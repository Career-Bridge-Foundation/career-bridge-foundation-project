import { supabaseServer } from '@/lib/supabase/server'
import { categoriesForRole } from './categories'

// Spec 23 Slice 5: registering and removing push devices, for
// /api/notifications/push. Service role; every query is scoped to the caller.

/** The browsers' push services. The server sends to whatever endpoint a
 *  browser registers, so anything else is refused: otherwise the endpoint
 *  field would let anyone make the server call an arbitrary URL. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Opera, Samsung Internet, Brave
  /^android\.googleapis\.com$/, // older Chrome subscriptions
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, // Firefox
  /^([a-z0-9-]+\.)*push\.apple\.com$/, // Safari on macOS and iOS
  /^([a-z0-9-]+\.)*notify\.windows\.com$/, // Edge on Windows
]

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname))
  } catch {
    return false
  }
}

/** "Chrome on Windows". Families only, as for known devices; no raw user agent. */
export function deviceLabel(ua: string | null): string {
  const s = ua ?? ''
  const browser = /Edg\//.test(s) ? 'Edge'
    : /OPR\/|Opera/.test(s) ? 'Opera'
    : /SamsungBrowser/.test(s) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(s) ? 'Firefox'
    : /Chrome\/|CriOS/.test(s) ? 'Chrome'
    : /Safari\//.test(s) ? 'Safari'
    : 'Browser'
  const os = /iPhone/.test(s) ? 'iPhone'
    : /iPad/.test(s) ? 'iPad'
    : /Android/.test(s) ? 'Android'
    : /CrOS/.test(s) ? 'ChromeOS'
    : /Windows/.test(s) ? 'Windows'
    : /Mac OS X|Macintosh/.test(s) ? 'Mac'
    : /Linux/.test(s) ? 'Linux'
    : 'a device'
  return `${browser} on ${os}`
}

export type DeviceView = { id: string; label: string; createdAt: string; lastSeenAt: string; endpointTail: string }

export async function listDevices(userId: string): Promise<DeviceView[]> {
  const { data } = await supabaseServer
    .from('push_subscriptions')
    .select('id, device_label, created_at, last_seen_at, endpoint')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
  return (data ?? []).map((d) => ({
    id: d.id as string,
    label: (d.device_label as string | null) ?? 'A browser',
    createdAt: d.created_at as string,
    lastSeenAt: d.last_seen_at as string,
    // Lets the page recognise "this device" without handing out endpoints.
    endpointTail: (d.endpoint as string).slice(-16),
  }))
}

/** Add or refresh this browser for the user. A browser registered by
 *  someone else before (a shared computer) moves to this user. */
export async function registerDevice(args: {
  userId: string
  endpoint: string
  p256dh: string
  auth: string
  userAgent: string | null
  replaces?: string | null
}): Promise<{ ok: true; isNew: boolean } | { ok: false; error: string }> {
  if (!isPushEndpoint(args.endpoint)) return { ok: false, error: 'not a browser push service' }
  const now = new Date().toISOString()
  const { data: existing } = await supabaseServer.from('push_subscriptions').select('id, user_id, revoked_at').eq('endpoint', args.endpoint).maybeSingle()
  const row = {
    user_id: args.userId,
    endpoint: args.endpoint,
    p256dh: args.p256dh,
    auth: args.auth,
    device_label: deviceLabel(args.userAgent),
    last_seen_at: now,
    failure_count: 0,
    revoked_at: null,
    revoked_reason: null,
  }
  const { error } = await supabaseServer.from('push_subscriptions').upsert(row, { onConflict: 'endpoint' })
  if (error) return { ok: false, error: 'could not save this device' }
  if (args.replaces && args.replaces !== args.endpoint) {
    await supabaseServer
      .from('push_subscriptions')
      .update({ revoked_at: now, revoked_reason: 'gone' })
      .eq('endpoint', args.replaces)
      .eq('user_id', args.userId)
  }
  const isNew = !existing || existing.user_id !== args.userId || existing.revoked_at !== null
  return { ok: true, isNew }
}

/** Heartbeat: refresh last_seen_at only if this browser is already this
 *  person's device. Never registers or moves a device: that needs a yes. */
export async function touchDevice(userId: string, endpoint: string): Promise<boolean> {
  const { data } = await supabaseServer
    .from('push_subscriptions')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('endpoint', endpoint)
    .is('revoked_at', null)
    .select('id')
  return !!data?.length
}

export async function removeDevice(args: { userId: string; endpoint?: string; id?: string; reason: 'unsubscribed' | 'signed_out' }): Promise<void> {
  let q = supabaseServer
    .from('push_subscriptions')
    .update({ revoked_at: new Date().toISOString(), revoked_reason: args.reason })
    .eq('user_id', args.userId)
    .is('revoked_at', null)
  if (args.endpoint) q = q.eq('endpoint', args.endpoint)
  else if (args.id) q = q.eq('id', args.id)
  else return
  await q
}

const STAFF = new Set(['mentor', 'reviewer', 'content_developer', 'partner', 'admin', 'super_admin'])

/** Push categories that aren't on by default but are the point of push for
 *  that role (12.6): critical platform alerts for admins, running out of
 *  credits for partner admins. */
const ROLE_PUSH_EXTRAS: Record<string, string[]> = {
  admin: ['platform_operations'],
  super_admin: ['platform_operations'],
  partner: ['partner_operations'],
}

/**
 * Staff who say yes to the push prompt get push for the categories where the
 * spec has it on by default for their role (12.2), unless they already chose
 * otherwise. Candidates get nothing switched on: their age isn't known, so
 * push stays off by default for them (13.4) and they pick categories in the
 * preference centre.
 */
export async function enableDefaultPush(userId: string, role: string): Promise<string[]> {
  if (!STAFF.has(role)) return []
  const extras = ROLE_PUSH_EXTRAS[role] ?? []
  const cats = categoriesForRole(role).filter((c) => c.channels.includes('push') && (c.defaultOn.includes('push') || extras.includes(c.key)))
  if (!cats.length) return []
  const { data: existing } = await supabaseServer
    .from('notification_preferences')
    .select('category')
    .eq('user_id', userId)
    .eq('channel', 'push')
  const chosen = new Set((existing ?? []).map((r) => r.category as string))
  const rows = cats
    .filter((c) => !chosen.has(c.key))
    .map((c) => ({ user_id: userId, category: c.key, channel: 'push', enabled: true, digest: 'immediate', updated_at: new Date().toISOString() }))
  if (!rows.length) return []
  const { error } = await supabaseServer.from('notification_preferences').upsert(rows, { onConflict: 'user_id,category,channel' })
  if (error) {
    console.error('[push] default categories not saved', error.message)
    return []
  }
  return rows.map((r) => r.category)
}
