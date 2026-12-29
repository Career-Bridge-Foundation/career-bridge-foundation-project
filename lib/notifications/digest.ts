import { supabaseServer } from '@/lib/supabase/server'
import { CATEGORIES, isCategoryKey } from './categories'
import { getEventDef } from './registry'
import { resolveBrand } from './brand'
import { inboxPathForRole } from './consoles'
import { notify } from './notify'
import { localParts, userTimezones } from './time'
import type { DigestItem } from './templates/digest'

// Spec 23 Slice 3: the digest builder (AC22), run hourly by pg_cron via
// /api/internal/notifications/digests.
//
// notify() parks an email as a delivery with digest_key 'daily' or 'weekly'
// and scheduled_for at the recipient's next 08:00 local (Monday for weekly).
// The dispatcher also parks the 4th non-mandatory email of a day there (AC18).
// claim_notification_deliveries() never claims these; this does:
//   1. Find due digest rows (scheduled_for <= now), grouped per person+period.
//   2. Claim them (scheduled -> sending, guarded on status so two runs can't
//      take the same rows).
//   3. Drop items already read in the app: they are 'skipped', 'seen in app'.
//   4. One digest.<period> event per person per local day. Its own email
//      then goes through the normal queue on the next sweep.
//   5. Mark the folded rows 'digested'.
//
// Not atomic: if step 4 fails the rows go back to 'scheduled' and the next
// hourly run retries. The dedupe key stops a double digest if step 5 fails
// after step 4 succeeded.

const PAGE = 1000

type DigestRow = {
  id: string
  notification_id: string | null
  recipient_user_id: string
  partner_id: string | null
  event_key: string
  category: string
  render_params: Record<string, unknown>
  digest_key: 'daily' | 'weekly'
  created_at: string
}

export type DigestRunResult = { people: number; digests: number; items: number; seen: number; errors: number }

export async function buildDueDigests(now = new Date()): Promise<DigestRunResult> {
  const result: DigestRunResult = { people: 0, digests: 0, items: 0, seen: 0, errors: 0 }

  const { data, error } = await supabaseServer
    .from('notification_deliveries')
    .select('id, notification_id, recipient_user_id, partner_id, event_key, category, render_params, digest_key, created_at')
    .eq('status', 'scheduled')
    .not('digest_key', 'is', null)
    .not('recipient_user_id', 'is', null)
    .lte('scheduled_for', now.toISOString())
    .order('created_at', { ascending: true })
    .limit(PAGE)
  if (error) throw new Error(`digest rows: ${error.message}`)

  const groups = new Map<string, DigestRow[]>()
  for (const row of (data ?? []) as DigestRow[]) {
    const k = `${row.recipient_user_id}|${row.digest_key}`
    const list = groups.get(k) ?? []
    list.push(row)
    groups.set(k, list)
  }
  if (!groups.size) return result

  const userIds = [...new Set([...groups.values()].map((g) => g[0].recipient_user_id))]
  const [zones, { data: roles }] = await Promise.all([
    userTimezones(userIds),
    supabaseServer.from('user_roles').select('user_id, role').in('user_id', userIds),
  ])
  const roleOf = new Map((roles ?? []).map((r) => [r.user_id as string, r.role as string]))

  for (const rows of groups.values()) {
    result.people++
    try {
      const folded = await buildOne(rows, { now, tz: zones.get(rows[0].recipient_user_id) ?? 'Europe/London', role: roleOf.get(rows[0].recipient_user_id) })
      result.items += folded.items
      result.seen += folded.seen
      if (folded.sent) result.digests++
    } catch (err) {
      result.errors++
      console.error('[digest] person failed', rows[0].recipient_user_id, err)
    }
  }
  return result
}

async function buildOne(
  rows: DigestRow[],
  ctx: { now: Date; tz: string; role: string | undefined },
): Promise<{ sent: boolean; items: number; seen: number }> {
  const userId = rows[0].recipient_user_id
  const period = rows[0].digest_key

  // Claim: only rows still 'scheduled' come back, so a concurrent run gets none.
  const { data: claimed, error: claimErr } = await supabaseServer
    .from('notification_deliveries')
    .update({ status: 'sending' })
    .in('id', rows.map((r) => r.id))
    .eq('status', 'scheduled')
    .select('id')
  if (claimErr) throw new Error(`claim: ${claimErr.message}`)
  const mine = new Set((claimed ?? []).map((r) => r.id as string))
  const owned = rows.filter((r) => mine.has(r.id))
  if (!owned.length) return { sent: false, items: 0, seen: 0 }

  // Inbox items behind the emails: read ones are dropped; unread ones give
  // the title, body and link.
  const notificationIds = owned.map((r) => r.notification_id).filter((id): id is string => !!id)
  const inbox = new Map<string, { title: string; body: string | null; action_url: string | null; read_at: string | null }>()
  if (notificationIds.length) {
    const { data } = await supabaseServer
      .from('notifications')
      .select('id, title, body, action_url, read_at')
      .in('id', notificationIds)
    for (const n of data ?? []) {
      inbox.set(n.id as string, {
        title: n.title as string,
        body: (n.body as string | null) ?? null,
        action_url: (n.action_url as string | null) ?? null,
        read_at: (n.read_at as string | null) ?? null,
      })
    }
  }

  const seenIds: string[] = []
  const keepIds: string[] = []
  const items: DigestItem[] = []
  const seenNotification = new Set<string>()
  const partnerId = owned.find((r) => r.partner_id)?.partner_id ?? null
  const brand = await resolveBrand(partnerId)

  for (const row of owned) {
    const n = row.notification_id ? inbox.get(row.notification_id) : undefined
    if (n?.read_at) {
      seenIds.push(row.id)
      continue
    }
    keepIds.push(row.id)
    // A collapsed inbox item can stand behind several emails: list it once.
    if (row.notification_id && n) {
      if (seenNotification.has(row.notification_id)) continue
      seenNotification.add(row.notification_id)
    }
    const item = n ? { title: n.title, body: n.body, url: n.action_url } : describe(row, brand)
    if (!item) continue
    items.push({
      label: isCategoryKey(row.category) ? CATEGORIES[row.category].label : 'Update',
      ...item,
    })
  }

  const finish = async (ids: string[], status: string, last_error: string | null) => {
    if (!ids.length) return
    const { error } = await supabaseServer
      .from('notification_deliveries')
      .update({ status, last_error })
      .in('id', ids)
    if (error) console.error(`[digest] mark ${status} failed`, error.message)
  }

  await finish(seenIds, 'skipped', 'seen in app')

  if (!items.length) {
    await finish(keepIds, 'skipped', 'digest: nothing left to send')
    return { sent: false, items: 0, seen: seenIds.length }
  }

  const day = localParts(ctx.now, ctx.tz)
  const stamp = `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`
  const res = await notify({
    eventKey: period === 'weekly' ? 'digest.weekly' : 'digest.daily',
    recipients: [{ userId }],
    partnerId,
    subject: { type: 'user', id: userId },
    payload: { period, items, moreCount: 0, inboxPath: inboxPathForRole(ctx.role) },
    dedupeKey: `digest.${period}:${userId}:${stamp}`,
    dispatch: 'none', // the minute sweep sends it
  })

  if (res.error) {
    // Hand the rows back so the next hourly run tries again.
    await finish(keepIds, 'scheduled', `digest: ${res.error}`)
    throw new Error(res.error)
  }
  await finish(keepIds, 'digested', res.eventId ? `digest event ${res.eventId}` : null)
  return { sent: true, items: items.length, seen: seenIds.length }
}

/** An email-only event has no inbox item: describe it from its own copy. */
function describe(
  row: DigestRow,
  brand: Awaited<ReturnType<typeof resolveBrand>>,
): Omit<DigestItem, 'label'> | null {
  const def = getEventDef(row.event_key)
  if (!def) return null
  // Sealed secrets never belong in a digest; digestable events don't carry any.
  const params: Record<string, unknown> = { ...(row.render_params ?? {}) }
  delete params._sealed
  try {
    if (def.inApp) {
      const c = def.inApp(params, { count: 1, brandName: brand.name })
      return { title: c.title, body: c.body ?? null, url: c.actionUrl ?? null }
    }
    if (def.email) {
      const r = def.email(params, { brand })
      if (r.kind === 'layout') return { title: r.content.heading, body: null, url: r.content.cta?.url ?? null }
      return { title: r.subject, body: null, url: null }
    }
  } catch (err) {
    console.error('[digest] describe failed', row.event_key, err)
  }
  return null
}
