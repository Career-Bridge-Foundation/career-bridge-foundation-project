import { createHash } from 'crypto'
import { supabaseServer } from '@/lib/supabase/server'
import { notify } from './notify'
import { DEFAULT_TIMEZONE, safeTimeZone, userTimezones } from './time'

// Spec 23 section 7.6, Slice 4: security notices. All mandatory. Every
// function fails soft (logs, never throws): a notice problem must not stop
// the change it reports.
//
// Sources:
//   password_changed   /api/auth/update-password (reset flow), and the
//                      Supabase security notice hook for every other path
//   email_changed      lib/admin/manage.ts updateUser (admin change, which
//                      skips confirmation, so this is its only control) and
//                      the hook for user-initiated changes
//   role_changed       manage.ts updateUser, admin/team, elevateUser
//   account_deleted    manage.ts deleteUser, sent inline before deletion
//   oauth_linked       the hook (identity_linked_notification)
//   account_changed    the hook: identity unlinked, phone, MFA
//   new_sign_in        checkNewSignIn(), from the first unread-count call of
//                      a page load (password sign-in has no server step)
//
// Paths that can fire twice for one change (the reset route and the hook
// both see a password change) share a dedupe key bucketed to 5 minutes.

const BUCKET_MS = 5 * 60_000
const bucket = (d = new Date()) => Math.floor(d.getTime() / BUCKET_MS)

export function formatAt(date: Date, tz: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTimeZone(tz),
    day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  }).format(date)
}

async function atFor(userId: string | null, date = new Date()): Promise<string> {
  if (!userId) return formatAt(date)
  const tz = (await userTimezones([userId])).get(userId) ?? DEFAULT_TIMEZONE
  return formatAt(date, tz)
}

const ROLE_LABEL: Record<string, string> = {
  candidate: 'Candidate',
  mentor: 'Mentor',
  partner: 'Partner admin',
  reviewer: 'Reviewer',
  content_developer: 'Content developer',
  admin: 'Admin',
  super_admin: 'Super admin',
}
export const roleLabel = (role: string | null | undefined) =>
  ROLE_LABEL[role ?? 'candidate'] ?? (role ?? 'candidate').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

function soft(tag: string) {
  return (err: unknown) => console.error(`[security] ${tag} failed`, err)
}

// ── Password ─────────────────────────────────────────────────

export async function notifyPasswordChanged(userId: string): Promise<void> {
  try {
    await notify({
      eventKey: 'security.password_changed',
      recipients: [{ userId }],
      subject: { type: 'user', id: userId },
      payload: { at: await atFor(userId) },
      dedupeKey: `security.password_changed:${userId}:${bucket()}`,
    })
  } catch (err) {
    soft('password_changed')(err)
  }
}

// ── Email (AC24: old and new address) ────────────────────────

export async function notifyEmailChanged(args: {
  userId: string
  oldEmail: string
  newEmail: string
  byAdmin: boolean
  actorUserId?: string | null
}): Promise<void> {
  const oldEmail = args.oldEmail.trim().toLowerCase()
  const newEmail = args.newEmail.trim().toLowerCase()
  if (!oldEmail || !newEmail || oldEmail === newEmail) return
  try {
    const at = await atFor(args.userId)
    const base = { oldEmail, newEmail, at, byAdmin: args.byAdmin }
    const key = `security.email_changed:${args.userId}:${newEmail}:${bucket()}`
    // To the person (in-app, and email to their account address, which is
    // now the new one), and separately to the address that was replaced.
    await notify({
      eventKey: 'security.email_changed',
      recipients: [{ userId: args.userId }],
      actorUserId: args.actorUserId ?? null,
      subject: { type: 'user', id: args.userId },
      payload: { ...base, audience: 'new' },
      dedupeKey: `${key}:new`,
    })
    await notify({
      eventKey: 'security.email_changed',
      recipients: [{ email: oldEmail, channels: ['email'] }],
      actorUserId: args.actorUserId ?? null,
      subject: { type: 'user', id: args.userId },
      payload: { ...base, audience: 'old' },
      dedupeKey: `${key}:old`,
    })
  } catch (err) {
    soft('email_changed')(err)
  }
}

// ── Role ─────────────────────────────────────────────────────

export async function notifyRoleChanged(args: {
  userId: string
  fromRole: string | null | undefined
  toRole: string | null | undefined
  actorUserId?: string | null
}): Promise<void> {
  const from = args.fromRole ?? 'candidate'
  const to = args.toRole ?? 'candidate'
  if (from === to) return
  try {
    await notify({
      eventKey: 'security.role_changed',
      recipients: [{ userId: args.userId }],
      actorUserId: args.actorUserId ?? null,
      subject: { type: 'user', id: args.userId },
      payload: { fromLabel: roleLabel(from), toLabel: roleLabel(to), at: await atFor(args.userId) },
      dedupeKey: `security.role_changed:${args.userId}:${from}:${to}:${bucket()}`,
    })
  } catch (err) {
    soft('role_changed')(err)
  }
}

// ── Deletion ─────────────────────────────────────────────────

/** Call before deleting: sent inline to the address, because once the
 *  account is gone there is no user to look the address up from. */
export async function notifyAccountDeleted(args: { userId: string; email: string | null | undefined; actorUserId?: string | null }): Promise<void> {
  if (!args.email) return
  try {
    const res = await notify({
      eventKey: 'security.account_deleted',
      recipients: [{ email: args.email }],
      actorUserId: args.actorUserId ?? null,
      subject: { type: 'user', id: args.userId },
      payload: { at: await atFor(args.userId) },
      dedupeKey: `security.account_deleted:${args.userId}`,
      dispatch: 'inline',
    })
    if (res.error) console.error('[security] account_deleted notice not sent', res.error)
  } catch (err) {
    soft('account_deleted')(err)
  }
}

// ── Supabase security notice hook ────────────────────────────

const PROVIDER_LABEL: Record<string, string> = {
  google: 'Google', linkedin: 'LinkedIn', linkedin_oidc: 'LinkedIn', github: 'GitHub', apple: 'Apple', azure: 'Microsoft', email: 'Email',
}
const providerLabel = (p: string | null | undefined) =>
  p ? PROVIDER_LABEL[p] ?? p.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : null

/** Supabase's own security notices (email_action_type ending in
 *  _notification). They carry no link or code, so they never need the
 *  in-memory secret path the other hook emails use. */
export const isSecurityNotice = (actionType: string) => actionType.endsWith('_notification')

/**
 * Handles one security notice from the Send Email hook. Returns true when
 * it was recognised. Never throws: the hook must answer 200 so a notice
 * problem never blocks the password, email or identity change itself.
 */
export async function notifySecurityFromHook(args: {
  actionType: string
  user: { id: string; email: string }
  emailData: { old_email?: string; provider?: string; factor_type?: string }
  hookId: string
}): Promise<boolean> {
  const { actionType, user, emailData } = args
  try {
    switch (actionType) {
      case 'password_changed_notification':
        await notifyPasswordChanged(user.id)
        return true
      case 'email_changed_notification':
        if (emailData.old_email) {
          await notifyEmailChanged({ userId: user.id, oldEmail: emailData.old_email, newEmail: user.email, byAdmin: false })
        } else {
          // No old address in the payload: tell the account holder only.
          await notify({
            eventKey: 'security.email_changed',
            recipients: [{ userId: user.id }],
            subject: { type: 'user', id: user.id },
            payload: { oldEmail: 'your previous address', newEmail: user.email, at: await atFor(user.id), audience: 'new', byAdmin: false },
            dedupeKey: `security.email_changed:${user.id}:${user.email.toLowerCase()}:${bucket()}:new`,
          })
        }
        return true
      case 'identity_linked_notification':
        await notify({
          eventKey: 'security.oauth_linked',
          recipients: [{ userId: user.id }],
          subject: { type: 'user', id: user.id },
          payload: { provider: providerLabel(emailData.provider) ?? 'A new sign-in method', at: await atFor(user.id) },
          dedupeKey: `security.oauth_linked:${args.hookId}`,
        })
        return true
      case 'identity_unlinked_notification':
      case 'phone_changed_notification':
      case 'mfa_factor_enrolled_notification':
      case 'mfa_factor_unenrolled_notification': {
        const change = ({
          identity_unlinked_notification: 'identity_unlinked',
          phone_changed_notification: 'phone_changed',
          mfa_factor_enrolled_notification: 'mfa_enrolled',
          mfa_factor_unenrolled_notification: 'mfa_unenrolled',
        } as const)[actionType]
        await notify({
          eventKey: 'security.account_changed',
          recipients: [{ userId: user.id }],
          subject: { type: 'user', id: user.id },
          payload: { change, detail: change === 'identity_unlinked' ? providerLabel(emailData.provider) : null, at: await atFor(user.id) },
          dedupeKey: `security.account_changed:${args.hookId}`,
        })
        return true
      }
      default:
        console.warn('[security] unknown Supabase security notice', actionType)
        return false
    }
  } catch (err) {
    soft(`hook ${actionType}`)(err)
    return true
  }
}

// ── New sign-in (AC25) ───────────────────────────────────────

const NINETY_DAYS = 90 * 86_400_000

/** Browser and OS family only. Deliberately coarse: no versions. */
export function deviceFamily(userAgent: string | null | undefined): { browser: string; os: string } {
  const ua = userAgent ?? ''
  const browser =
    /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : 'a browser'
  const os =
    /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : 'an unknown system'
  return { browser, os }
}

export function deviceHash(userAgent: string | null | undefined, country: string | null | undefined): string {
  const { browser, os } = deviceFamily(userAgent)
  return createHash('sha256').update(`${browser}|${os}|${(country ?? '').toUpperCase()}`).digest('hex')
}

function countryName(code: string | null | undefined): string | null {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return null
  try {
    return new Intl.DisplayNames(['en-GB'], { type: 'region' }).of(code.toUpperCase()) ?? null
  } catch {
    return null
  }
}

/**
 * Records the device and sends security.new_sign_in when it hasn't been
 * seen for this person in 90 days. A person's very first device is recorded
 * silently: an alert on the first ever sign-in only teaches people to
 * ignore these. Returns the device hash, for the caller's "already checked
 * today" cookie, or null if the check couldn't run.
 */
export async function checkNewSignIn(args: { userId: string; userAgent: string | null; country: string | null }): Promise<string | null> {
  const hash = deviceHash(args.userAgent, args.country)
  try {
    const now = new Date()
    const { data: rows, error } = await supabaseServer
      .from('user_known_devices')
      .select('device_hash, last_seen')
      .eq('user_id', args.userId)
    if (error) throw new Error(error.message)

    const known = (rows ?? []).find((r) => r.device_hash === hash)
    const stale = known && now.getTime() - Date.parse(known.last_seen as string) > NINETY_DAYS
    const isNew = !known && (rows ?? []).length > 0

    const { error: upErr } = await supabaseServer
      .from('user_known_devices')
      .upsert({ user_id: args.userId, device_hash: hash, last_seen: now.toISOString() }, { onConflict: 'user_id,device_hash' })
    if (upErr) throw new Error(upErr.message)

    if (isNew || stale) {
      const { browser, os } = deviceFamily(args.userAgent)
      await notify({
        eventKey: 'security.new_sign_in',
        recipients: [{ userId: args.userId }],
        subject: { type: 'user', id: args.userId },
        payload: { device: `${browser} on ${os}`, country: countryName(args.country), at: await atFor(args.userId, now) },
        dedupeKey: `security.new_sign_in:${args.userId}:${hash}:${Math.floor(now.getTime() / 86_400_000)}`,
      })
    }
    return hash
  } catch (err) {
    soft('new_sign_in')(err)
    return null
  }
}
