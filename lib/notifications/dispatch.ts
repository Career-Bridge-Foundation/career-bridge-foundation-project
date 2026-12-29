import { supabaseServer } from '@/lib/supabase/server'
import { getEventDef, isDigestEvent, isPushUrgent, isUrgent, senderFor, type EventDef } from './registry'
import { CATEGORIES, isCategoryKey } from './categories'
import { inQuietHours, nextDailyDigest, quietHoursEnd, userTimezones, DEFAULT_TIMEZONE } from './time'
import { resolveBrand, type Brand } from './brand'
import { sendNotificationEmail } from './channels/email'
import { checkSuppression } from './suppression'
import { NonRetryableRenderError } from './templates/auth'
import { raiseOpsAlert } from './ops'
import { unseal } from './seal'
import { sendPush } from './channels/push'
import { lockScreenSafe, safePushUrl } from './pushSafety'

// Spec 23 section 5.4: claims due deliveries and sends them.
//   Retries:      1, 5, 30 and 120 minutes, then 'failed'.
//   Idempotency:  the delivery id is the Resend Idempotency-Key.
//   Concurrency:  claim_notification_deliveries() uses FOR UPDATE SKIP LOCKED.
//   Batch size:   50 per sweep.
//   Daily cap:    at most 3 non-mandatory emails per recipient per rolling
//                 24 hours. Excess goes to the next daily digest when the
//                 category has one (Slice 3), otherwise it is skipped.

const BACKOFF_MINUTES = [1, 5, 30, 120]
const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1
const DAILY_CAP = 3
const SENT_STATUSES = ['sent', 'delivered', 'delayed', 'bounced', 'complained']

export type DeliveryRow = {
  id: string
  event_id: string
  notification_id: string | null
  recipient_user_id: string | null
  recipient_email: string | null
  partner_id: string | null
  channel: 'email' | 'push'
  event_key: string
  category: string
  mandatory: boolean
  template_key: string
  render_params: Record<string, unknown>
  retryable: boolean
  attempt_count: number
  created_at: string
}

export type DispatchOutcome = {
  id: string
  status: 'sent' | 'queued' | 'failed' | 'suppressed' | 'skipped'
  error?: string
}

type Caches = {
  emails: Map<string, string | null>
  brands: Map<string, Promise<Brand>>
  zones: Map<string, string>
}

export async function dispatchDeliveries(args: {
  ids?: string[]
  limit?: number
  transient?: Record<string, unknown>
} = {}): Promise<DispatchOutcome[]> {
  const { data, error } = await supabaseServer.rpc('claim_notification_deliveries', {
    p_limit: args.limit ?? 50,
    p_ids: args.ids ?? null,
  })
  if (error) throw new Error(`claim_notification_deliveries: ${error.message}`)

  const rows = (data ?? []) as DeliveryRow[]
  const caches: Caches = { emails: new Map(), brands: new Map(), zones: new Map() }
  const outcomes: DispatchOutcome[] = []
  // Small concurrency: fast enough for 50 rows inside the time limit,
  // gentle on Resend's rate limit.
  for (let i = 0; i < rows.length; i += 5) {
    const batch = rows.slice(i, i + 5)
    outcomes.push(...(await Promise.all(batch.map((row) => processDelivery(row, caches, args.transient)))))
  }
  return outcomes
}

async function finish(row: DeliveryRow, patch: Record<string, unknown>): Promise<void> {
  const { error } = await supabaseServer.from('notification_deliveries').update(patch).eq('id', row.id)
  if (error) console.error('[dispatch] status update failed', row.id, error.message)
}

async function recipientEmail(row: DeliveryRow, caches: Caches): Promise<string | null> {
  if (row.recipient_email) return row.recipient_email
  if (!row.recipient_user_id) return null
  if (caches.emails.has(row.recipient_user_id)) return caches.emails.get(row.recipient_user_id)!
  const { data } = await supabaseServer.auth.admin.getUserById(row.recipient_user_id)
  const email = data?.user?.email ?? null
  caches.emails.set(row.recipient_user_id, email)
  return email
}

function brandFor(partnerId: string | null, caches: Caches): Promise<Brand> {
  const key = partnerId ?? 'neutral'
  let p = caches.brands.get(key)
  if (!p) {
    p = resolveBrand(partnerId)
    caches.brands.set(key, p)
  }
  return p
}

async function recipientZone(row: DeliveryRow, caches: Caches): Promise<string> {
  const id = row.recipient_user_id
  if (!id) return DEFAULT_TIMEZONE
  if (!caches.zones.has(id)) caches.zones.set(id, (await userTimezones([id])).get(id) ?? DEFAULT_TIMEZONE)
  return caches.zones.get(id)!
}

/** Put a claimed row back to wait, without using up one of its attempts. */
async function holdUntil(row: DeliveryRow, at: Date, patch: Record<string, unknown>): Promise<void> {
  await finish(row, {
    status: 'scheduled',
    scheduled_for: at.toISOString(),
    next_attempt_at: null,
    attempt_count: Math.max(0, row.attempt_count - 1),
    ...patch,
  })
}

async function overDailyCap(row: DeliveryRow, email: string): Promise<boolean> {
  // The digest is where over-cap email goes, so it never counts against itself.
  if (row.mandatory || isDigestEvent(row.event_key)) return false
  const since = new Date(Date.now() - 86_400_000).toISOString()
  let q = supabaseServer
    .from('notification_deliveries')
    .select('id', { count: 'exact', head: true })
    .eq('channel', 'email')
    .eq('mandatory', false)
    .in('status', SENT_STATUSES)
    .gte('created_at', since)
    .neq('id', row.id)
  q = row.recipient_user_id ? q.eq('recipient_user_id', row.recipient_user_id) : q.ilike('recipient_email', email)
  const { count } = await q
  return (count ?? 0) >= DAILY_CAP
}

async function alreadySeen(row: DeliveryRow): Promise<boolean> {
  // The inbox item linked to this email was read (from the bell, the inbox
  // or the page itself via markSubjectSeen), so the email has nothing new.
  if (!row.notification_id) return false
  const { data } = await supabaseServer
    .from('notifications')
    .select('read_at')
    .eq('id', row.notification_id)
    .maybeSingle()
  return !!data?.read_at
}

async function emailSwitchedOff(row: DeliveryRow): Promise<boolean> {
  // A person may unsubscribe between notify() and the send.
  if (row.mandatory || !row.recipient_user_id) return false
  const { data } = await supabaseServer
    .from('notification_preferences')
    .select('enabled, digest')
    .eq('user_id', row.recipient_user_id)
    .eq('category', row.category)
    .eq('channel', 'email')
    .maybeSingle()
  return !!data && (data.enabled === false || data.digest === 'off')
}

async function processDelivery(
  row: DeliveryRow,
  caches: Caches,
  transient: Record<string, unknown> | undefined,
): Promise<DispatchOutcome> {
  try {
    const def = getEventDef(row.event_key)
    if (row.channel === 'push') return await processPush(row, def as EventDef<unknown> | undefined, caches, transient)
    if (!def?.email) {
      await finish(row, { status: 'failed', last_error: `no email template for ${row.event_key}` })
      return { id: row.id, status: 'failed', error: 'no template' }
    }

    const email = await recipientEmail(row, caches)
    if (!email) {
      await finish(row, { status: 'failed', last_error: 'recipient has no email address' })
      return { id: row.id, status: 'failed', error: 'no address' }
    }

    const suppression = await checkSuppression({ email, category: row.category, mandatory: row.mandatory })
    if (suppression.suppressed) {
      await finish(row, { status: 'suppressed', last_error: suppression.reason })
      return { id: row.id, status: 'suppressed', error: suppression.reason }
    }
    if (def.skipEmailIfSeen && (await alreadySeen(row))) {
      await finish(row, { status: 'skipped', last_error: 'seen in app' })
      return { id: row.id, status: 'skipped', error: 'seen' }
    }
    if (await emailSwitchedOff(row)) {
      await finish(row, { status: 'skipped', last_error: 'switched off by recipient' })
      return { id: row.id, status: 'skipped' }
    }
    // Quiet hours (AC21): non-urgent email waits until 08:00 local.
    if (!isUrgent(def, row.mandatory)) {
      const tz = await recipientZone(row, caches)
      const now = new Date()
      if (inQuietHours(now, tz)) {
        await holdUntil(row, quietHoursEnd(now, tz), { last_error: 'quiet_hours' })
        return { id: row.id, status: 'queued', error: 'quiet_hours' }
      }
    }
    // Daily cap (AC18): the 4th non-mandatory email in 24 hours goes to the
    // next daily digest if its category has one, otherwise it is dropped.
    if (await overDailyCap(row, email)) {
      const digestable = isCategoryKey(row.category) && CATEGORIES[row.category].digestable
      if (digestable && row.recipient_user_id) {
        await holdUntil(row, nextDailyDigest(new Date(), await recipientZone(row, caches)), {
          digest_key: 'daily',
          last_error: 'daily_cap: moved to digest',
        })
        return { id: row.id, status: 'queued', error: 'daily_cap_digest' }
      }
      await finish(row, { status: 'skipped', last_error: 'daily_cap' })
      return { id: row.id, status: 'skipped', error: 'daily_cap' }
    }

    const brand = await brandFor(senderFor(def, row.render_params) === 'neutral' ? null : row.partner_id, caches)

    let rendered
    try {
      // Sealed secrets (seal.ts) and in-memory values join the stored params.
      const { _sealed, ...stored } = row.render_params as Record<string, unknown> & { _sealed?: string }
      const params = { ...stored, ...(typeof _sealed === 'string' ? unseal(_sealed) : {}), ...(transient ?? {}) }
      rendered = def.email(params, { brand }, transient)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await finish(row, { status: 'failed', last_error: `render: ${message}` })
      if (row.mandatory) await onMandatoryFailure(row)
      return { id: row.id, status: 'failed', error: err instanceof NonRetryableRenderError ? message : `render: ${message}` }
    }

    const result = await sendNotificationEmail({ row, to: email, brand, rendered })

    if (result.ok) {
      await finish(row, {
        status: 'sent',
        provider_message_id: result.id,
        sender_domain: brand.senderDomain,
        last_error: null,
        next_attempt_at: null,
      })
      return { id: row.id, status: 'sent' }
    }

    const canRetry = result.retryable && row.retryable && row.attempt_count < MAX_ATTEMPTS
    if (canRetry) {
      const minutes = BACKOFF_MINUTES[Math.min(row.attempt_count, BACKOFF_MINUTES.length) - 1] ?? 1
      await finish(row, {
        status: 'queued',
        next_attempt_at: new Date(Date.now() + minutes * 60_000).toISOString(),
        last_error: result.error,
      })
      return { id: row.id, status: 'queued', error: result.error }
    }

    await finish(row, { status: 'failed', last_error: result.error })
    if (row.mandatory) await onMandatoryFailure(row)
    return { id: row.id, status: 'failed', error: result.error }
  } catch (err) {
    // Unexpected (DB down mid-send): put it back for the sweep.
    const message = err instanceof Error ? err.message : String(err)
    console.error('[dispatch] unexpected error', row.id, message)
    const retry = row.retryable && row.attempt_count < MAX_ATTEMPTS
    await finish(row, retry
      ? { status: 'queued', next_attempt_at: new Date(Date.now() + 60_000).toISOString(), last_error: message }
      : { status: 'failed', last_error: message })
    return { id: row.id, status: retry ? 'queued' : 'failed', error: message }
  }
}

// ── Push (Slice 5, section 12) ───────────────────────────────

/** Where a tap lands when the event has no link of its own. */
const PUSH_FALLBACK: Record<string, string> = {
  platform_operations: '/admin/notifications',
  partner_operations: '/partner/notifications',
}

async function pushSwitchedOff(row: DeliveryRow): Promise<boolean> {
  if (!row.recipient_user_id) return true
  const { data } = await supabaseServer
    .from('notification_preferences')
    .select('enabled')
    .eq('user_id', row.recipient_user_id)
    .eq('category', row.category)
    .eq('channel', 'push')
    .maybeSingle()
  // Push is only ever on by choice: no row means off.
  return !data || data.enabled === false
}

async function processPush(
  row: DeliveryRow,
  def: EventDef<unknown> | undefined,
  caches: Caches,
  transient: Record<string, unknown> | undefined,
): Promise<DispatchOutcome> {
  if (!def?.push) {
    await finish(row, { status: 'failed', last_error: `no push template for ${row.event_key}` })
    return { id: row.id, status: 'failed', error: 'no template' }
  }
  if (!row.recipient_user_id) {
    await finish(row, { status: 'failed', last_error: 'push needs an account' })
    return { id: row.id, status: 'failed', error: 'no account' }
  }
  // Already read in the app: nothing to buzz about.
  if (await alreadySeen(row)) {
    await finish(row, { status: 'skipped', last_error: 'seen in app' })
    return { id: row.id, status: 'skipped', error: 'seen' }
  }
  if (await pushSwitchedOff(row)) {
    await finish(row, { status: 'skipped', last_error: 'switched off by recipient' })
    return { id: row.id, status: 'skipped' }
  }
  // 12.6: quiet hours, except critical platform alerts and allocation exhausted.
  if (!isPushUrgent(def)) {
    const tz = await recipientZone(row, caches)
    const now = new Date()
    if (inQuietHours(now, tz)) {
      await holdUntil(row, quietHoursEnd(now, tz), { last_error: 'quiet_hours' })
      return { id: row.id, status: 'queued', error: 'quiet_hours' }
    }
  }

  const { _sealed, ...stored } = row.render_params as Record<string, unknown> & { _sealed?: string }
  const params = { ...stored, ...(typeof _sealed === 'string' ? unseal(_sealed) : {}), ...(transient ?? {}) }
  let link: string | undefined
  try {
    link = def.inApp?.(params, { count: 1, brandName: '' }).actionUrl
  } catch {
    link = undefined
  }
  const raw = def.push(params)
  // 12.4: a second check that nothing from the payload reaches the lock screen.
  const safe = lockScreenSafe(raw, stored)
  if (safe.replaced) console.warn('[dispatch] push text replaced with a generic one', row.event_key, safe.replaced)
  const url = safePushUrl(raw.url ?? link, PUSH_FALLBACK[row.category] ?? '/notifications')

  const result = await sendPush({
    userId: row.recipient_user_id,
    message: { title: safe.content.title, body: safe.content.body, url, tag: `${row.event_key}:${row.event_id}` },
    urgent: isPushUrgent(def),
  })
  switch (result.status) {
    case 'sent':
      await finish(row, { status: 'sent', last_error: result.failed ? `${result.failed} device(s) failed, ${result.revoked} revoked` : null, next_attempt_at: null })
      return { id: row.id, status: 'sent' }
    case 'not_configured':
      await finish(row, { status: 'skipped', last_error: 'push is not configured (VAPID keys missing)' })
      return { id: row.id, status: 'skipped', error: 'not configured' }
    case 'no_devices':
      await finish(row, { status: 'skipped', last_error: 'no active devices' })
      return { id: row.id, status: 'skipped', error: 'no devices' }
    case 'all_revoked':
      await finish(row, { status: 'skipped', last_error: `all ${result.revoked} device(s) revoked (404 or 410)` })
      return { id: row.id, status: 'skipped', error: 'devices revoked' }
    case 'failed': {
      if (result.retryable && row.retryable && row.attempt_count < MAX_ATTEMPTS) {
        const minutes = BACKOFF_MINUTES[Math.min(row.attempt_count, BACKOFF_MINUTES.length) - 1] ?? 1
        await finish(row, { status: 'queued', next_attempt_at: new Date(Date.now() + minutes * 60_000).toISOString(), last_error: result.error })
        return { id: row.id, status: 'queued', error: result.error }
      }
      await finish(row, { status: 'failed', last_error: result.error })
      return { id: row.id, status: 'failed', error: result.error }
    }
  }
}

async function onMandatoryFailure(row: DeliveryRow): Promise<void> {
  // Never alert about an alert.
  if (row.event_key.startsWith('ops.')) return
  const hour = new Date().toISOString().slice(0, 13)
  const since = new Date(Date.now() - 3_600_000).toISOString()
  const [{ count: failed }, { count: attempted }, { count: mandatoryFailed }] = await Promise.all([
    supabaseServer.from('notification_deliveries').select('id', { count: 'exact', head: true }).eq('channel', 'email')
      .eq('status', 'failed').gte('updated_at', since),
    supabaseServer.from('notification_deliveries').select('id', { count: 'exact', head: true }).eq('channel', 'email')
      .in('status', [...SENT_STATUSES, 'failed']).gte('updated_at', since),
    supabaseServer.from('notification_deliveries').select('id', { count: 'exact', head: true }).eq('channel', 'email')
      .eq('status', 'failed').eq('mandatory', true).gte('updated_at', since),
  ])
  await raiseOpsAlert(
    'ops.delivery_failures',
    {
      windowLabel: 'last hour',
      failed: failed ?? 0,
      attempted: attempted ?? 0,
      ratePct: attempted ? Math.round(((failed ?? 0) / attempted) * 1000) / 10 : 0,
      mandatoryFailed: mandatoryFailed ?? 1,
      trigger: 'mandatory',
    },
    `ops.delivery_failures:mandatory:${hour}`,
  )
}
