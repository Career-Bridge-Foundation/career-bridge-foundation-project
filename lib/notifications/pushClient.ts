// Spec 23 Slice 5: browser side of push. Client components only.

export type PushSupport =
  | 'supported'
  | 'unsupported' // no service worker or Push API
  | 'ios_needs_install' // iPhone or iPad in Safari: works only from the Home Screen
  | 'ios_too_old' // iOS before 16.4

const SW_PATH = '/sw.js'
const HEARTBEAT_KEY = 'cb_push_heartbeat'
// Set while push is on in this browser, so we can tell "permission was taken
// away" from "never turned on" (section 11.6).
const PUSH_ON_KEY = 'cb_push_on'
const DAY = 86_400_000

function rememberPushOn(on: boolean) {
  try {
    if (on) localStorage.setItem(PUSH_ON_KEY, '1')
    else localStorage.removeItem(PUSH_ON_KEY)
  } catch {
    // storage blocked: only the "push has stopped" banner is lost
  }
}

/** Push was on in this browser, but its permission has since been blocked
 *  ('denied') or reset ('default'). Null if nothing is wrong. */
export function pushPermissionLost(): 'denied' | 'default' | null {
  try {
    if (pushSupport() !== 'supported' || localStorage.getItem(PUSH_ON_KEY) !== '1') return null
    const p = permission()
    return p === 'denied' || p === 'default' ? p : null
  } catch {
    return null
  }
}

/** The person closed the banner: don't show it again unless they turn push
 *  back on and lose it again. */
export const forgetPushPermissionLost = () => rememberPushOn(false)

function isIos(): boolean {
  const ua = navigator.userAgent
  // iPadOS 13+ reports itself as a Mac; touch gives it away.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

function iosVersion(): number | null {
  const m = navigator.userAgent.match(/OS (\d+)[._](\d+)/)
  return m ? Number(m[1]) + Number(m[2]) / 100 : null
}

function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
}

export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported'
  if (isIos()) {
    const v = iosVersion()
    if (v !== null && v < 16.04) return 'ios_too_old'
    if (!isStandalone()) return 'ios_needs_install'
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  return 'supported'
}

export function permission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/')
  return existing ?? navigator.serviceWorker.register(SW_PATH, { scope: '/' })
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  return reg ? reg.pushManager.getSubscription() : null
}

export type PushConfig = { configured: boolean; publicKey: string | null; devices: { id: string; label: string; createdAt: string; lastSeenAt: string; endpointTail: string }[] }

export async function loadPushConfig(): Promise<PushConfig | null> {
  const res = await fetch('/api/notifications/push', { cache: 'no-store' }).catch(() => null)
  return res?.ok ? ((await res.json()) as PushConfig) : null
}

/** Ask permission (must be called from a click), subscribe this browser and
 *  register it. Returns the categories switched on (staff prompt only). */
export async function turnOnPush(args: { publicKey: string; enableDefaults: boolean }): Promise<{ ok: true; enabledCategories: string[] } | { ok: false; reason: 'denied' | 'unsupported' | 'failed' }> {
  if (pushSupport() !== 'supported') return { ok: false, reason: 'unsupported' }
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return { ok: false, reason: 'denied' }
  try {
    const reg = await registration()
    await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(args.publicKey) }))
    const res = await fetch('/api/notifications/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON(), enableDefaults: args.enableDefaults }),
    })
    if (!res.ok) return { ok: false, reason: 'failed' }
    const body = (await res.json()) as { enabledCategories?: string[] }
    localStorage.setItem(HEARTBEAT_KEY, String(Date.now()))
    rememberPushOn(true)
    return { ok: true, enabledCategories: body.enabledCategories ?? [] }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

/** Stop push in this browser, for this person. */
export async function turnOffPush(reason: 'unsubscribed' | 'signed_out' = 'unsubscribed'): Promise<void> {
  rememberPushOn(false)
  const sub = await currentSubscription().catch(() => null)
  if (!sub) return
  await fetch('/api/notifications/push', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint, reason }),
    keepalive: true,
  }).catch(() => null)
  await sub.unsubscribe().catch(() => false)
}

/** Call before signing out: a shared computer must not keep getting the
 *  previous person's notifications. Never blocks sign-out for long. */
export async function forgetPushOnSignOut(): Promise<void> {
  try {
    await Promise.race([turnOffPush('signed_out'), new Promise((r) => setTimeout(r, 1500))])
  } catch {
    // never stop a sign-out
  }
}

/** Once a day, tell the server this browser is still subscribed, so it
 *  isn't pruned as unused after 90 days (12.5). Silent. */
export async function pushHeartbeat(): Promise<void> {
  try {
    if (pushSupport() !== 'supported' || permission() !== 'granted') return
    const last = Number(localStorage.getItem(HEARTBEAT_KEY) ?? 0)
    if (Date.now() - last < DAY) return
    const sub = await currentSubscription()
    if (!sub) return
    localStorage.setItem(HEARTBEAT_KEY, String(Date.now()))
    rememberPushOn(true) // browsers that turned push on before this was tracked
    await fetch('/api/notifications/push', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    })
  } catch {
    // silent
  }
}

export function endpointTail(sub: PushSubscription | null): string | null {
  return sub ? sub.endpoint.slice(-16) : null
}
