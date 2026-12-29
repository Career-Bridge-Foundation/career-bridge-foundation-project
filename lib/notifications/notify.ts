import { after } from 'next/server'
import { supabaseServer } from '@/lib/supabase/server'
import { CATEGORIES, isMandatory, type Channel } from './categories'
import { getEventDef, senderFor, type EventKey, type EventPayloads } from './registry'
import { loadPartnerDisabledCategories, loadPreferences, resolveChannel } from './preferences'
import { resolveBrand } from './brand'
import { dispatchDeliveries, type DispatchOutcome } from './dispatch'
import { seal } from './seal'
import { nextDailyDigest, nextWeeklyDigest, userTimezones } from './time'
import { usersWithDevices } from './channels/push'

// Spec 23 section 5: the single entry point for every notification.
//
// notify() records the event, the inbox items and the delivery rows in
// Postgres BEFORE anything is sent (outbox pattern, decision 3), then
// dispatches the deliveries. Anything that fails or is scheduled for later
// is picked up by the dispatcher sweep. notify() never throws: a failed
// notification must never fail the business action that caused it.
//
// Not atomic: the event, inbox rows and delivery rows are separate inserts,
// done in dependency order. If a later insert fails, the event row exists
// with fewer children; calling notify() again with the same dedupeKey
// returns the existing event without filling the gap. The error is logged
// and returned so callers can report it.

export type Recipient =
  | { userId: string; email?: undefined; channels?: Channel[] }
  | { email: string; userId?: undefined; channels?: Channel[] }

export type NotifyInput<K extends EventKey> = {
  eventKey: K
  recipients: Recipient[]
  /** Partner whose sender and settings apply; null for Evidentize-owned matters. */
  partnerId?: string | null
  actorUserId?: string | null
  /** What the event is about, for the delivery log. */
  subject?: { type: string; id: string }
  payload: EventPayloads[K]
  /** Unique per real-world event. Same key twice = one event (AC2). */
  dedupeKey: string
  /** Send later. Defaults to now. */
  scheduledFor?: Date | string
  /** 'after' (default): send once the response is sent. 'inline': send now
   *  and return the outcomes. 'none': leave it to the sweep. */
  dispatch?: 'after' | 'inline' | 'none'
  /** In-memory values for an inline or after() send only. Never stored. */
  transient?: Record<string, unknown>
}

export type NotifyResult = {
  eventId: string | null
  deduped: boolean
  notificationIds: string[]
  deliveryIds: string[]
  /** Present when dispatch is 'inline'. */
  outcomes?: DispatchOutcome[]
  error?: string
}

const EMPTY: Omit<NotifyResult, 'eventId' | 'deduped'> = { notificationIds: [], deliveryIds: [] }

export async function notify<K extends EventKey>(input: NotifyInput<K>): Promise<NotifyResult> {
  try {
    return await notifyUnsafe(input)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[notify] failed', input.eventKey, input.dedupeKey, message)
    return { eventId: null, deduped: false, ...EMPTY, error: message }
  }
}

async function notifyUnsafe<K extends EventKey>(input: NotifyInput<K>): Promise<NotifyResult> {
  const def = getEventDef(input.eventKey)
  if (!def) throw new Error(`unknown event key: ${input.eventKey}`)
  if (!input.dedupeKey) throw new Error('dedupeKey is required')

  const partnerId = input.partnerId ?? null
  const category = CATEGORIES[def.category]

  // ── 0. Secrets out of the stored payload ──────────────────
  // Sealed fields never reach the event row. The delivery row gets them
  // encrypted (so the sweep can retry), or not at all if no key is set, in
  // which case only the in-memory first send can render the email.
  const fullPayload = input.payload as unknown as Record<string, unknown>
  let storedPayload = fullPayload
  let renderParams = fullPayload
  let transient = input.transient
  let retryable = def.retryable !== false
  if (def.sealedFields?.length) {
    const secret: Record<string, unknown> = {}
    storedPayload = { ...fullPayload }
    for (const f of def.sealedFields) {
      secret[f] = fullPayload[f]
      delete storedPayload[f]
    }
    const sealed = seal(secret)
    renderParams = sealed ? { ...storedPayload, _sealed: sealed } : storedPayload
    transient = { ...(transient ?? {}), ...secret }
    if (!sealed) {
      retryable = false
      console.warn('[notify] NOTIFICATIONS_SEAL_KEY not set: secret fields are not stored, so this email cannot be retried', input.eventKey)
    }
  }

  // ── 1. Event (outbox) ─────────────────────────────────────
  const { data: created, error: eventError } = await supabaseServer
    .from('notification_events')
    .insert({
      event_key: input.eventKey,
      partner_id: partnerId,
      actor_user_id: input.actorUserId ?? null,
      subject_type: input.subject?.type ?? null,
      subject_id: input.subject?.id ?? null,
      payload: storedPayload,
      dedupe_key: input.dedupeKey,
    })
    .select('id')
    .single()

  if (eventError) {
    if (eventError.code === '23505') {
      const { data: existing } = await supabaseServer
        .from('notification_events')
        .select('id')
        .eq('dedupe_key', input.dedupeKey)
        .maybeSingle()
      return { eventId: (existing?.id as string) ?? null, deduped: true, ...EMPTY }
    }
    throw new Error(`event insert: ${eventError.message}`)
  }
  const eventId = created.id as string

  // ── 2. Who gets what ─────────────────────────────────────
  const seen = new Set<string>()
  const recipients = input.recipients.filter((r) => {
    const k = r.userId ? `u:${r.userId}` : `e:${r.email!.trim().toLowerCase()}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const userIds = recipients.filter((r) => r.userId).map((r) => r.userId as string)
  const [prefs, partnerDisabled] = await Promise.all([
    loadPreferences(userIds),
    loadPartnerDisabledCategories(partnerId),
  ])

  const allows = (r: Recipient, channel: Channel): boolean => {
    if (r.channels && !r.channels.includes(channel)) return false
    if (!r.userId) {
      // People without accounts: email only, and only what the event sends.
      return channel === 'email' && def.channels.includes('email')
    }
    return resolveChannel({
      category: def.category,
      channel,
      eventChannels: def.channels,
      userPrefs: prefs.get(r.userId),
      partnerDisabled,
      eventDefaultOn: def.defaultOn,
    })
  }

  // ── 3. Inbox items ───────────────────────────────────────
  const notificationIdByUser = new Map<string, string>()
  // Repeats already covered by an email that hasn't gone out yet.
  const covered = new Set<string>()
  let inAppUsers = def.inApp ? recipients.filter((r) => r.userId && allows(r, 'in_app')) : []
  if (inAppUsers.length && def.inApp) {
    const brand = await resolveBrand(senderFor(def, input.payload) === 'neutral' ? null : partnerId)
    const expiresAt = new Date(Date.now() + category.retentionDays * 86_400_000).toISOString()

    // Collapse (section 5.4.6): an unread item with the same key, updated
    // inside the window, absorbs this one and shows a count instead.
    const collapseKey = def.collapse ? def.collapse.key(input.payload) : null
    if (collapseKey && def.collapse) {
      const since = new Date(Date.now() - def.collapse.windowMinutes * 60_000).toISOString()
      const { data: open } = await supabaseServer
        .from('notifications')
        .select('id, recipient_user_id, collapse_count')
        .in('recipient_user_id', inAppUsers.map((r) => r.userId as string))
        .eq('collapse_key', collapseKey)
        .is('read_at', null)
        .gt('updated_at', since)
      for (const row of open ?? []) {
        const count = ((row.collapse_count as number) ?? 1) + 1
        const c = def.inApp(input.payload, { count, brandName: brand.name })
        const { error } = await supabaseServer
          .from('notifications')
          .update({ collapse_count: count, title: c.title, body: c.body ?? null, action_url: c.actionUrl ?? null, updated_at: new Date().toISOString() })
          .eq('id', row.id as string)
        if (!error) notificationIdByUser.set(row.recipient_user_id as string, row.id as string)
      }
      inAppUsers = inAppUsers.filter((r) => !notificationIdByUser.has(r.userId as string))

      if (def.collapse.mergeDeliveries && notificationIdByUser.size) {
        const { data: held } = await supabaseServer
          .from('notification_deliveries')
          .select('recipient_user_id')
          .in('notification_id', [...notificationIdByUser.values()])
          .eq('channel', 'email')
          .in('status', ['queued', 'scheduled'])
        for (const row of held ?? []) covered.add(row.recipient_user_id as string)
      }
    }

    if (inAppUsers.length) {
      const content = def.inApp(input.payload, { count: 1, brandName: brand.name })
      const { data: rows, error } = await supabaseServer
        .from('notifications')
        .insert(
          inAppUsers.map((r) => ({
            event_id: eventId,
            recipient_user_id: r.userId,
            partner_id: partnerId,
            event_key: input.eventKey,
            category: def.category,
            title: content.title,
            body: content.body ?? null,
            action_url: content.actionUrl ?? null,
            severity: content.severity ?? def.severity ?? 'info',
            collapse_key: collapseKey,
            expires_at: expiresAt,
          })),
        )
        .select('id, recipient_user_id')
      if (error) throw new Error(`notifications insert: ${error.message}`)
      for (const row of rows ?? []) notificationIdByUser.set(row.recipient_user_id as string, row.id as string)
    }
  }

  // ── 4. Delivery rows (email) ─────────────────────────────
  // An event may hold its email back (e.g. results: only email if the page
  // isn't seen within 10 minutes). In-app items are never delayed.
  const scheduledFor = input.scheduledFor
    ? new Date(input.scheduledFor)
    : new Date(Date.now() + (def.emailDelayMinutes ?? 0) * 60_000)
  const later = scheduledFor.getTime() > Date.now() + 5_000
  const emailRecipients = def.email ? recipients.filter((r) => allows(r, 'email') && !(r.userId && covered.has(r.userId))) : []
  const mandatoryEmail = isMandatory(def.category, 'email')

  // Digest routing (Slice 3): a person who chose daily or weekly email for
  // this category, or an event that defaults to a digest, gets the email
  // folded into their next summary at 08:00 local. Never for mandatory email.
  const digestFor = new Map<string, 'daily' | 'weekly'>()
  if (!mandatoryEmail && CATEGORIES[def.category].digestable) {
    for (const r of emailRecipients) {
      if (!r.userId) continue
      const row = prefs.get(r.userId)?.find((p) => p.category === def.category && p.channel === 'email')
      const choice = row ? row.digest : (def.defaultDigest ?? CATEGORIES[def.category].defaultDigest)
      if (choice === 'daily' || choice === 'weekly') digestFor.set(r.userId, choice)
    }
  }
  const zones = digestFor.size ? await userTimezones([...digestFor.keys()]) : new Map<string, string>()
  const now = new Date()

  let deliveryIds: string[] = []
  let immediateIds: string[] = []
  if (emailRecipients.length) {
    const { data: rows, error } = await supabaseServer
      .from('notification_deliveries')
      .insert(
        emailRecipients.map((r) => {
          const digest = r.userId ? digestFor.get(r.userId) : undefined
          const tz = (r.userId && zones.get(r.userId)) || 'Europe/London'
          const digestAt = digest === 'weekly' ? nextWeeklyDigest(now, tz) : digest === 'daily' ? nextDailyDigest(now, tz) : null
          return {
          event_id: eventId,
          notification_id: r.userId ? notificationIdByUser.get(r.userId) ?? null : null,
          recipient_user_id: r.userId ?? null,
          recipient_email: r.userId ? null : r.email!.trim(),
          partner_id: partnerId,
          channel: 'email',
          event_key: input.eventKey,
          category: def.category,
          // People without accounts can't reach a preference centre, so
          // mandatory follows the category for them too.
          mandatory: mandatoryEmail,
          template_key: input.eventKey,
          render_params: renderParams,
          retryable,
          status: later || digestAt ? 'scheduled' : 'queued',
          scheduled_for: (digestAt ?? scheduledFor).toISOString(),
          digest_key: digest ?? null,
          }
        }),
      )
      .select('id, digest_key')
    if (error) throw new Error(`deliveries insert: ${error.message}`)
    deliveryIds = (rows ?? []).map((r) => r.id as string)
    immediateIds = (rows ?? []).filter((r) => !r.digest_key).map((r) => r.id as string)
  }

  // ── 4b. Push (Slice 5) ──────────────────────────────────
  // One delivery per person (the dispatcher sends to each of their devices),
  // only for people who turned push on for this category and have a device.
  // Sent straight away: an email delay doesn't hold the push back.
  let pushIds: string[] = []
  const pushWanted = def.push ? recipients.filter((r) => r.userId && allows(r, 'push') && !covered.has(r.userId)).map((r) => r.userId as string) : []
  if (pushWanted.length) {
    const withDevices = await usersWithDevices(pushWanted)
    const pushUsers = pushWanted.filter((id) => withDevices.has(id))
    if (pushUsers.length) {
      const sendAt = input.scheduledFor ? new Date(input.scheduledFor) : new Date()
      const pushLater = sendAt.getTime() > Date.now() + 5_000
      const { data: rows, error } = await supabaseServer
        .from('notification_deliveries')
        .insert(pushUsers.map((userId) => ({
          event_id: eventId,
          notification_id: notificationIdByUser.get(userId) ?? null,
          recipient_user_id: userId,
          recipient_email: null,
          partner_id: partnerId,
          channel: 'push',
          event_key: input.eventKey,
          category: def.category,
          mandatory: false,
          template_key: input.eventKey,
          render_params: renderParams,
          retryable,
          status: pushLater ? 'scheduled' : 'queued',
          scheduled_for: sendAt.toISOString(),
          digest_key: null,
        })))
        .select('id')
      if (error) console.error('[notify] push deliveries insert failed (inbox and email unaffected)', error.message)
      const ids = (rows ?? []).map((r) => r.id as string)
      deliveryIds = [...deliveryIds, ...ids]
      if (!pushLater) pushIds = ids
    }
  }

  const result: NotifyResult = {
    eventId,
    deduped: false,
    notificationIds: [...notificationIdByUser.values()],
    deliveryIds,
  }

  // ── 5. Dispatch ─────────────────────────────────────────
  const dispatchIds = [...(later ? [] : immediateIds), ...pushIds]
  if (!dispatchIds.length) return result
  const mode = input.dispatch ?? 'after'
  if (mode === 'inline') {
    result.outcomes = await dispatchDeliveries({ ids: dispatchIds, transient })
  } else if (mode === 'after') {
    const run = () =>
      dispatchDeliveries({ ids: dispatchIds, transient }).catch((err) =>
        console.error('[notify] after() dispatch failed; the sweep will retry', err),
      )
    try {
      after(run)
    } catch {
      // Outside a request (e.g. a script): send now without blocking.
      void run()
    }
  }
  return result
}
