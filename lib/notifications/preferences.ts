import { supabaseServer } from '@/lib/supabase/server'
import {
  CATEGORIES, categoriesForRole, isMandatory,
  type CategoryKey, type Channel,
} from './categories'

// Spec 23 section 5.3: preference resolution, in this order, for each
// recipient, event and channel:
//   1. Registry doesn't list the channel for the event -> skip.
//   2. Channel mandatory for the category -> send.
//   3. Partner switched the category off for its people -> skip (non-mandatory only).
//   4. User has a preference row -> use it.
//   5. Otherwise the category default, adjusted for audience age rules.

export type Digest = 'immediate' | 'daily' | 'weekly' | 'off'
export type PreferenceRow = { category: string; channel: Channel; enabled: boolean; digest: Digest }

/** Spec 23 section 8.2: the only categories a partner may switch off. */
export const PARTNER_SWITCHABLE: CategoryKey[] = ['reminders', 'portfolio_sharing']

export async function loadPreferences(userIds: string[]): Promise<Map<string, PreferenceRow[]>> {
  const out = new Map<string, PreferenceRow[]>()
  if (!userIds.length) return out
  const { data, error } = await supabaseServer
    .from('notification_preferences')
    .select('user_id, category, channel, enabled, digest')
    .in('user_id', userIds)
  if (error) throw new Error(`loadPreferences: ${error.message}`)
  for (const row of data ?? []) {
    const list = out.get(row.user_id as string) ?? []
    list.push({
      category: row.category as string,
      channel: row.channel as Channel,
      enabled: row.enabled as boolean,
      digest: row.digest as Digest,
    })
    out.set(row.user_id as string, list)
  }
  return out
}

export async function loadPartnerDisabledCategories(partnerId: string | null): Promise<CategoryKey[]> {
  if (!partnerId) return []
  const { data } = await supabaseServer
    .from('partner_notification_settings')
    .select('disabled_categories')
    .eq('partner_id', partnerId)
    .maybeSingle()
  const list = (data?.disabled_categories as string[] | null) ?? []
  return list.filter((c): c is CategoryKey => (PARTNER_SWITCHABLE as string[]).includes(c))
}

/** Category default, adjusted for audience age rules (section 13.4). Age is
 *  not captured yet (decision D4), so the under-18 safe defaults apply to
 *  everyone: push is off until a person turns it on. */
export function defaultEnabled(category: CategoryKey, channel: Channel): boolean {
  if (channel === 'push') return false
  return CATEGORIES[category].defaultOn.includes(channel)
}

export function resolveChannel(args: {
  category: CategoryKey
  channel: Channel
  eventChannels: Channel[]
  userPrefs: PreferenceRow[] | undefined
  partnerDisabled: CategoryKey[]
  /** The event's own default (registry defaultOn), if it has one. */
  eventDefaultOn?: Channel[]
}): boolean {
  const { category, channel, eventChannels, userPrefs, partnerDisabled, eventDefaultOn } = args
  if (!eventChannels.includes(channel)) return false
  if (isMandatory(category, channel)) return true
  if (partnerDisabled.includes(category)) return false
  const row = userPrefs?.find((p) => p.category === category && p.channel === channel)
  if (row) return row.enabled && !(channel === 'email' && row.digest === 'off')
  if (eventDefaultOn) return channel !== 'push' && eventDefaultOn.includes(channel)
  return defaultEnabled(category, channel)
}

// ── Preference centre ────────────────────────────────────────

export type PreferenceCell = {
  channel: Channel
  available: boolean
  mandatory: boolean
  enabled: boolean
}

export type PreferenceMatrixRow = {
  category: CategoryKey
  label: string
  description: string
  cells: PreferenceCell[]
  digestable: boolean
  digest: Digest
  /** Switched off by the person's programme (section 8.2). */
  partnerDisabled: boolean
}

export async function getPreferenceMatrix(args: {
  userId: string
  role: string
  partnerId: string | null
  /** Push column only appears once a device subscription exists (Slice 5). */
  includePush: boolean
}): Promise<PreferenceMatrixRow[]> {
  const [prefs, partnerDisabled] = await Promise.all([
    loadPreferences([args.userId]),
    loadPartnerDisabledCategories(args.partnerId),
  ])
  const rows = prefs.get(args.userId) ?? []
  const channels: Channel[] = args.includePush ? ['in_app', 'email', 'push'] : ['in_app', 'email']

  return categoriesForRole(args.role).map((c) => {
    const emailRow = rows.find((r) => r.category === c.key && r.channel === 'email')
    return {
      category: c.key,
      label: c.label,
      description: c.description,
      digestable: c.digestable,
      digest: emailRow?.digest ?? c.defaultDigest ?? 'immediate',
      partnerDisabled: partnerDisabled.includes(c.key),
      cells: channels.map((ch) => {
        const available = c.channels.includes(ch)
        const mandatory = available && isMandatory(c.key, ch)
        const row = rows.find((r) => r.category === c.key && r.channel === ch)
        return {
          channel: ch,
          available,
          mandatory,
          enabled: !available ? false : mandatory ? true : row ? row.enabled : defaultEnabled(c.key, ch),
        }
      }),
    }
  })
}

export type PreferenceUpdate = { category: string; channel: Channel; enabled: boolean; digest?: Digest }

/** Saves preference changes. Mandatory cells and categories the role can't
 *  receive are rejected, so the API can't be used to switch them off (AC13). */
export async function savePreferences(args: {
  userId: string
  role: string
  updates: PreferenceUpdate[]
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const allowed = new Set(categoriesForRole(args.role).map((c) => c.key))
  const rows: Record<string, unknown>[] = []
  const now = new Date().toISOString()

  for (const u of args.updates) {
    if (!allowed.has(u.category as CategoryKey)) return { ok: false, error: `unknown category: ${u.category}` }
    const cat = CATEGORIES[u.category as CategoryKey]
    if (!cat.channels.includes(u.channel)) return { ok: false, error: `${u.category} has no ${u.channel} channel` }
    if (isMandatory(cat.key, u.channel)) {
      if (!u.enabled) return { ok: false, error: `${cat.label} ${u.channel} is required and cannot be switched off` }
      continue // nothing to store: mandatory cells are always on
    }
    if (u.digest && !cat.digestable && u.digest !== 'immediate') {
      return { ok: false, error: `${cat.label} has no digest option` }
    }
    rows.push({
      user_id: args.userId,
      category: cat.key,
      channel: u.channel,
      enabled: u.enabled,
      digest: u.channel === 'email' && u.digest ? u.digest : 'immediate',
      updated_at: now,
    })
  }

  // Summary emails are their own hidden category (unsubscribable from the
  // email footer). Choosing a summary here switches them back on.
  if (rows.some((r) => r.channel === 'email' && r.enabled && (r.digest === 'daily' || r.digest === 'weekly'))) {
    rows.push({ user_id: args.userId, category: 'digests', channel: 'email', enabled: true, digest: 'immediate', updated_at: now })
  }

  if (!rows.length) return { ok: true }
  const { error } = await supabaseServer
    .from('notification_preferences')
    .upsert(rows, { onConflict: 'user_id,category,channel' })
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}
