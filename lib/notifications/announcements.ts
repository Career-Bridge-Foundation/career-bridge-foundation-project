import { z } from 'zod'
import { supabaseServer } from '@/lib/supabase/server'
import { disciplines as DISCIPLINES } from '@/lib/disciplines-data'
import { notify } from './notify'
import { userTimezones } from './time'
import { formatWindow, isSafeLink } from './announcementFormat'
import type { AudienceRole } from './categories'
import type { AnnouncementPayload } from './templates/announcements'

// Spec 23 section 11, Slice 4: announcements. Admins write platform ones
// here; partner admins (Slice 4b) use the same functions with partnerId set.
//
// Lifecycle: draft → scheduled (starts_at ahead) or live → ended / withdrawn.
// - The banner: GET /api/announcements/active reads live rows (and scheduled
//   ones whose start has passed, in case the sweep is a minute behind) and
//   filters them through matchesAudience() for the viewer.
// - The inbox item (and the email, critical or legal only) is fanned out by
//   publishAnnouncement() when it goes live: straight away from the admin
//   route, or by runAnnouncementSweep() from the every-minute dispatch sweep.
//   Fan-out is idempotent (one dedupe key per recipient batch), so a re-run
//   after a crash completes it without doubling anything; published_at is
//   set only once it has finished.
// - Not atomic: rows, audit and fan-out are separate writes. A failed audit
//   insert is logged and does not undo the change.

export const AUDIENCE_ROLES: AudienceRole[] = ['candidate', 'mentor', 'reviewer', 'content_developer', 'partner', 'admin', 'super_admin']
const DISCIPLINE_SLUGS = DISCIPLINES.map((d) => d.slug)

export const normDisc = (s: string | null | undefined) =>
  (s ?? '').toLowerCase().replace(/[\s&]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-')

export type Audience = { roles?: AudienceRole[]; partner_ids?: string[]; disciplines?: string[] }
export type Severity = 'info' | 'warning' | 'critical'
export type Kind = 'general' | 'maintenance' | 'legal'
export type Status = 'draft' | 'scheduled' | 'live' | 'ended' | 'withdrawn'

export type AnnouncementRow = {
  id: string
  author_user_id: string | null
  partner_id: string | null
  audience: Audience
  severity: Severity
  kind: Kind
  title: string
  body: string
  cta_label: string | null
  cta_url: string | null
  starts_at: string
  ends_at: string | null
  window_starts_at: string | null
  window_ends_at: string | null
  dismissible: boolean
  send_email: boolean
  status: Status
  published_at: string | null
  withdrawn_at: string | null
  withdrawn_by: string | null
  created_at: string
  updated_at: string
}

const COLS =
  'id, author_user_id, partner_id, audience, severity, kind, title, body, cta_label, cta_url, starts_at, ends_at, window_starts_at, window_ends_at, dismissible, send_email, status, published_at, withdrawn_at, withdrawn_by, created_at, updated_at'

/** Critical banners can't be dismissed before their end time (11.3). */
export const effectiveDismissible = (a: Pick<AnnouncementRow, 'severity' | 'dismissible'>) =>
  a.severity !== 'critical' && a.dismissible

// ── Validation ───────────────────────────────────────────────

const iso = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'must be a date and time')

export const AudienceSchema = z.object({
  roles: z.array(z.enum(AUDIENCE_ROLES as [AudienceRole, ...AudienceRole[]])).max(AUDIENCE_ROLES.length).optional(),
  partner_ids: z.array(z.string().uuid()).max(200).optional(),
  disciplines: z.array(z.string().refine((d) => DISCIPLINE_SLUGS.includes(d), 'unknown discipline')).max(DISCIPLINE_SLUGS.length).optional(),
}).strict()

export const DraftSchema = z.object({
  title: z.string().trim().min(1, 'a title is required').max(120),
  body: z.string().trim().min(1, 'a message is required').max(2000),
  ctaLabel: z.string().trim().max(40).nullish(),
  ctaUrl: z.string().trim().max(500).nullish(),
  severity: z.enum(['info', 'warning', 'critical']),
  kind: z.enum(['general', 'maintenance', 'legal']),
  audience: AudienceSchema,
  startsAt: iso.nullish(),
  endsAt: iso.nullish(),
  windowStartsAt: iso.nullish(),
  windowEndsAt: iso.nullish(),
  dismissible: z.boolean().default(true),
  sendEmail: z.boolean().default(false),
})
export type DraftInput = z.infer<typeof DraftSchema>

const DAY = 86_400_000

/** The row fields for a draft, or the first problem with it. Rules from
 *  section 11 that the database can't check (it checks the rest again). */
export function toRow(input: DraftInput, now = new Date()): { ok: true; row: Partial<AnnouncementRow> } | { ok: false; error: string } {
  const ctaLabel = input.ctaLabel?.trim() || null
  const ctaUrl = input.ctaUrl?.trim() || null
  if (!!ctaLabel !== !!ctaUrl) return { ok: false, error: 'a call to action needs both a label and a link' }
  if (ctaUrl && !isSafeLink(ctaUrl)) return { ok: false, error: 'the call to action link must be an app path like /simulations or an https:// address' }

  let severity = input.severity
  const startsAt = input.startsAt ? new Date(input.startsAt) : now
  let endsAt = input.endsAt ? new Date(input.endsAt) : null
  let windowStartsAt: Date | null = null
  let windowEndsAt: Date | null = null

  if (input.kind === 'maintenance') {
    if (!input.windowStartsAt || !input.windowEndsAt) return { ok: false, error: 'maintenance needs the start and end of the downtime' }
    windowStartsAt = new Date(input.windowStartsAt)
    windowEndsAt = new Date(input.windowEndsAt)
    if (windowEndsAt <= windowStartsAt) return { ok: false, error: 'the downtime must end after it starts' }
    if (windowStartsAt <= now) return { ok: false, error: 'the downtime must be in the future' }
    // 11.5: a critical banner at least 24 hours before planned downtime.
    severity = 'critical'
    if (windowStartsAt.getTime() - startsAt.getTime() < DAY) {
      return { ok: false, error: 'the banner must start at least 24 hours before the downtime. For unplanned downtime, use a general critical announcement instead' }
    }
    endsAt = endsAt ?? windowEndsAt
  }
  if (endsAt && endsAt <= startsAt) return { ok: false, error: 'the end must be after the start' }
  if (endsAt && endsAt <= now) return { ok: false, error: 'the end must be in the future' }
  // A banner nobody can dismiss needs an end, or it stays until withdrawn.
  if (severity === 'critical' && !endsAt) return { ok: false, error: 'a critical announcement needs an end time, because it cannot be dismissed' }
  if (input.sendEmail && severity !== 'critical' && input.kind !== 'legal') {
    return { ok: false, error: 'email can only be sent for critical or legal announcements' }
  }

  const a = input.audience
  return {
    ok: true,
    row: {
      title: input.title.trim(),
      body: input.body.trim(),
      cta_label: ctaLabel,
      cta_url: ctaUrl,
      severity,
      kind: input.kind,
      audience: {
        ...(a.roles?.length ? { roles: [...new Set(a.roles)] } : {}),
        ...(a.partner_ids?.length ? { partner_ids: [...new Set(a.partner_ids)] } : {}),
        ...(a.disciplines?.length ? { disciplines: [...new Set(a.disciplines)] } : {}),
      },
      starts_at: startsAt.toISOString(),
      ends_at: endsAt?.toISOString() ?? null,
      window_starts_at: windowStartsAt?.toISOString() ?? null,
      window_ends_at: windowEndsAt?.toISOString() ?? null,
      dismissible: severity === 'critical' ? false : input.dismissible,
      send_email: input.sendEmail,
    },
  }
}

// ── Partner announcements (Slice 4b) ─────────────────────────
// Not reviewed before publishing (decision D6), so the scope is narrow
// instead: their own candidates and mentors, disciplines in their range,
// general info or warning banners only, no email, a few at a time. Misuse
// is handled by the audit trail, the admin record of each one published,
// and admin removal.

export const PARTNER_ROLES: AudienceRole[] = ['candidate', 'mentor']
export const PARTNER_MAX_ACTIVE = 3

/** The partner's draft, narrowed to what partners may send, or a problem. */
export function narrowPartnerDraft(input: DraftInput, range: { slugs: string[] }): { ok: true; input: DraftInput } | { ok: false; error: string } {
  if (input.kind !== 'general') return { ok: false, error: 'programme announcements can only be general announcements' }
  if (input.severity === 'critical') return { ok: false, error: 'programme announcements can be info or warning, not critical' }
  if (input.sendEmail) return { ok: false, error: 'programme announcements are shown in the app only, not emailed' }
  const roles = input.audience.roles?.length ? input.audience.roles : PARTNER_ROLES
  if (roles.some((r) => !PARTNER_ROLES.includes(r))) return { ok: false, error: 'programme announcements can reach your candidates and mentors only' }
  const discs = input.audience.disciplines ?? []
  const outside = discs.filter((d) => !range.slugs.includes(d))
  if (outside.length) return { ok: false, error: `not in your programme's disciplines: ${outside.join(', ')}` }
  return {
    ok: true,
    input: { ...input, audience: { roles: [...new Set(roles)], ...(discs.length ? { disciplines: discs } : {}) }, windowStartsAt: null, windowEndsAt: null },
  }
}

export async function partnerActiveCount(partnerId: string, exceptId?: string): Promise<number> {
  let q = supabaseServer.from('announcements').select('id', { count: 'exact', head: true }).eq('partner_id', partnerId).in('status', ['scheduled', 'live'])
  if (exceptId) q = q.neq('id', exceptId)
  const { count } = await q
  return count ?? 0
}

// ── Audience ─────────────────────────────────────────────────

export type Viewer = { userId: string; role: string; partnerId: string | null; disciplines: Set<string> | null }

/** One rule for the banner, the inbox fan-out and the preview count.
 *  A list left empty doesn't filter. disciplines null means "not loaded",
 *  only allowed when no announcement filters by discipline. */
export function matchesAudience(a: Pick<AnnouncementRow, 'audience' | 'partner_id'>, v: Viewer): boolean {
  // A partner announcement only ever reaches that partner's people (11.1).
  if (a.partner_id && v.partnerId !== a.partner_id) return false
  const { roles, partner_ids, disciplines } = a.audience ?? {}
  if (roles?.length && !roles.includes(v.role as AudienceRole)) return false
  if (partner_ids?.length && (!v.partnerId || !partner_ids.includes(v.partnerId))) return false
  if (disciplines?.length) {
    if (!v.disciplines) return false
    if (!disciplines.some((d) => v.disciplines!.has(normDisc(d)))) return false
  }
  return true
}

const needsDisciplines = (list: Pick<AnnouncementRow, 'audience'>[]) => list.some((a) => (a.audience?.disciplines?.length ?? 0) > 0)

const PAGE = 1000

async function allRows<T>(table: string, cols: string, opts: { notRevoked?: boolean } = {}): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabaseServer.from(table).select(cols).range(from, from + PAGE - 1)
    if (opts.notRevoked) q = q.is('revoked_at', null)
    const { data, error } = await q
    if (error) throw new Error(`${table}: ${error.message}`)
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < PAGE) return out
  }
}

/** Disciplines per user: candidates by entitlement, mentors by assignment,
 *  reviewers by reviewer discipline. Normalised. */
async function disciplinesByUser(portfolioToUser: Map<string, string>): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  const add = (uid: string | undefined, d: string | null) => {
    if (!uid || !d) return
    if (!out.has(uid)) out.set(uid, new Set())
    out.get(uid)!.add(normDisc(d))
  }
  const [ent, men, rev] = await Promise.all([
    allRows<{ candidate_id: string; discipline: string }>('candidate_entitlements', 'candidate_id, discipline', { notRevoked: true }),
    allRows<{ mentor_user_id: string; discipline: string }>('mentor_disciplines', 'mentor_user_id, discipline', { notRevoked: true }),
    allRows<{ reviewer_id: string; discipline: string }>('reviewer_disciplines', 'reviewer_id, discipline'),
  ])
  for (const r of ent) add(portfolioToUser.get(r.candidate_id), r.discipline)
  for (const r of men) add(r.mentor_user_id, r.discipline)
  for (const r of rev) add(r.reviewer_id, r.discipline)
  return out
}

/** The viewer's facts for the banner. Role and partner as getCurrentUserRole
 *  gives them; a candidate's partner is the one that provisioned them. */
export async function viewerFor(ctx: { userId: string; role: string; partnerId: string | null }, withDisciplines: boolean): Promise<Viewer> {
  let partnerId = ctx.partnerId
  let portfolioId: string | null = null
  if (ctx.role === 'candidate') {
    const { data } = await supabaseServer.from('portfolio_profiles').select('id, provisioned_by_partner').eq('user_id', ctx.userId).maybeSingle()
    partnerId = partnerId ?? ((data?.provisioned_by_partner as string | null) ?? null)
    portfolioId = (data?.id as string | null) ?? null
  }
  let discs: Set<string> | null = null
  if (withDisciplines) {
    discs = new Set()
    const add = (rows: { discipline: string | null }[] | null) => rows?.forEach((r) => r.discipline && discs!.add(normDisc(r.discipline)))
    if (ctx.role === 'candidate' && portfolioId) {
      const { data } = await supabaseServer.from('candidate_entitlements').select('discipline').eq('candidate_id', portfolioId).is('revoked_at', null)
      add(data as never)
    } else if (ctx.role === 'mentor') {
      const { data } = await supabaseServer.from('mentor_disciplines').select('discipline').eq('mentor_user_id', ctx.userId).is('revoked_at', null)
      add(data as never)
    } else if (ctx.role === 'reviewer') {
      const { data } = await supabaseServer.from('reviewer_disciplines').select('discipline').eq('reviewer_id', ctx.userId)
      add(data as never)
    }
  }
  return { userId: ctx.userId, role: ctx.role, partnerId, disciplines: discs }
}

/** Everyone an announcement can reach: every account that isn't suspended,
 *  with role and partner resolved the way getCurrentUserRole resolves them. */
export async function audienceMembers(a: Pick<AnnouncementRow, 'audience' | 'partner_id'>): Promise<Viewer[]> {
  const users: { id: string; role?: string; partnerId?: string | null }[] = []
  const now = Date.now()
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseServer.auth.admin.listUsers({ page, perPage: PAGE })
    if (error) throw new Error(`listUsers: ${error.message}`)
    for (const u of data.users) {
      const banned = (u as { banned_until?: string | null }).banned_until
      if (banned && new Date(banned).getTime() > now) continue
      const meta = (u.app_metadata ?? {}) as { user_role?: string; partner_id?: string }
      users.push({ id: u.id, role: meta.user_role, partnerId: meta.partner_id ?? null })
    }
    if (data.users.length < PAGE) break
  }
  const [roles, portfolios] = await Promise.all([
    allRows<{ user_id: string; role: string; partner_id: string | null }>('user_roles', 'user_id, role, partner_id'),
    allRows<{ id: string; user_id: string; provisioned_by_partner: string | null }>('portfolio_profiles', 'id, user_id, provisioned_by_partner'),
  ])
  const roleBy = new Map(roles.map((r) => [r.user_id, r]))
  const portfolioBy = new Map(portfolios.map((p) => [p.user_id, p]))
  const discs = needsDisciplines([a]) ? await disciplinesByUser(new Map(portfolios.map((p) => [p.id, p.user_id]))) : null

  const out: Viewer[] = []
  for (const u of users) {
    const r = roleBy.get(u.id)
    const role = u.role ?? r?.role ?? 'candidate'
    const partnerId = u.partnerId ?? r?.partner_id ?? (role === 'candidate' ? portfolioBy.get(u.id)?.provisioned_by_partner ?? null : null)
    const v: Viewer = { userId: u.id, role, partnerId, disciplines: discs ? (discs.get(u.id) ?? new Set()) : null }
    if (matchesAudience(a, v)) out.push(v)
  }
  return out
}

/** Audience preview for the composer (section 16.4). */
export async function audienceCount(a: Pick<AnnouncementRow, 'audience' | 'partner_id'>): Promise<{ total: number; byRole: Record<string, number> }> {
  const members = await audienceMembers(a)
  const byRole: Record<string, number> = {}
  for (const m of members) byRole[m.role] = (byRole[m.role] ?? 0) + 1
  return { total: members.length, byRole }
}

// ── Reads ────────────────────────────────────────────────────

export async function getAnnouncement(id: string): Promise<AnnouncementRow | null> {
  const { data } = await supabaseServer.from('announcements').select(COLS).eq('id', id).maybeSingle()
  return (data as AnnouncementRow | null) ?? null
}

export async function listAnnouncements(opts: { partnerId?: string | null; limit?: number } = {}): Promise<AnnouncementRow[]> {
  let q = supabaseServer.from('announcements').select(COLS).order('created_at', { ascending: false }).limit(opts.limit ?? 100)
  if (opts.partnerId !== undefined) q = opts.partnerId === null ? q.is('partner_id', null) : q.eq('partner_id', opts.partnerId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []) as AnnouncementRow[]
}

export type ActiveAnnouncement = {
  id: string
  title: string
  body: string
  severity: Severity
  kind: Kind
  ctaLabel: string | null
  ctaUrl: string | null
  windowStartsAt: string | null
  windowEndsAt: string | null
  endsAt: string | null
  dismissible: boolean
}

const RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 }

async function activeRows(now: Date): Promise<AnnouncementRow[]> {
  const nowIso = now.toISOString()
  const { data, error } = await supabaseServer
    .from('announcements')
    .select(COLS)
    .in('status', ['scheduled', 'live'])
    .lte('starts_at', nowIso)
    .or(`ends_at.is.null,ends_at.gt."${nowIso}"`)
    .order('starts_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(error.message)
  return withoutSuspendedPartners((data ?? []) as AnnouncementRow[])
}

/** A suspended programme's announcements stop showing (and aren't fanned
 *  out) until it is restored. */
async function withoutSuspendedPartners(rows: AnnouncementRow[]): Promise<AnnouncementRow[]> {
  const ids = [...new Set(rows.map((r) => r.partner_id).filter((x): x is string => !!x))]
  if (!ids.length) return rows
  const { data } = await supabaseServer.from('partners').select('id, status').in('id', ids)
  const ok = new Set((data ?? []).filter((p) => p.status === 'approved').map((p) => p.id as string))
  return rows.filter((r) => !r.partner_id || ok.has(r.partner_id))
}

/** Banners for this viewer, most severe first, without ones they dismissed. */
export async function activeFor(ctx: { userId: string; role: string; partnerId: string | null }, now = new Date()): Promise<ActiveAnnouncement[]> {
  const rows = await activeRows(now)
  if (!rows.length) return []
  const viewer = await viewerFor(ctx, needsDisciplines(rows))
  const mine = rows.filter((a) => matchesAudience(a, viewer))
  if (!mine.length) return []
  const { data: dismissed } = await supabaseServer
    .from('announcement_dismissals')
    .select('announcement_id')
    .eq('user_id', ctx.userId)
    .in('announcement_id', mine.map((a) => a.id))
  const gone = new Set((dismissed ?? []).map((d) => d.announcement_id as string))
  return mine
    .filter((a) => !(gone.has(a.id) && effectiveDismissible(a)))
    .sort((x, y) => RANK[x.severity] - RANK[y.severity] || y.starts_at.localeCompare(x.starts_at))
    .map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      severity: a.severity,
      kind: a.kind,
      ctaLabel: a.cta_label,
      ctaUrl: a.cta_url && isSafeLink(a.cta_url) ? a.cta_url : null,
      windowStartsAt: a.window_starts_at,
      windowEndsAt: a.window_ends_at,
      endsAt: a.ends_at,
      dismissible: effectiveDismissible(a),
    }))
}

export async function dismiss(ctx: { userId: string; role: string; partnerId: string | null }, id: string): Promise<{ ok: boolean; status: number; error?: string }> {
  const a = await getAnnouncement(id)
  const now = Date.now()
  const active = a && ['scheduled', 'live'].includes(a.status) && Date.parse(a.starts_at) <= now && (!a.ends_at || Date.parse(a.ends_at) > now)
  if (!a || !active) return { ok: false, status: 404, error: 'not found' }
  const viewer = await viewerFor(ctx, needsDisciplines([a]))
  if (!matchesAudience(a, viewer)) return { ok: false, status: 404, error: 'not found' }
  if (!effectiveDismissible(a)) return { ok: false, status: 409, error: 'this announcement cannot be dismissed' }
  const { error } = await supabaseServer
    .from('announcement_dismissals')
    .upsert({ announcement_id: id, user_id: ctx.userId }, { onConflict: 'announcement_id,user_id', ignoreDuplicates: true })
  if (error) return { ok: false, status: 500, error: 'could not dismiss' }
  return { ok: true, status: 200 }
}

// ── Writes ───────────────────────────────────────────────────

export type Actor = { userId: string; role: string }
type AuditAction = 'created' | 'updated' | 'scheduled' | 'published' | 'ended' | 'withdrawn' | 'removed_by_admin'

export async function audit(a: AnnouncementRow, actor: Actor | null, action: AuditAction): Promise<void> {
  const { error } = await supabaseServer.from('announcement_audit').insert({
    announcement_id: a.id,
    partner_id: a.partner_id,
    actor_user_id: actor?.userId ?? null,
    actor_role: actor?.role ?? 'system',
    action,
    snapshot: a,
  })
  if (error) console.error('[announcements] audit insert failed', a.id, action, error.message)
}

/** Draft, or published: scheduled if it starts later, live now otherwise.
 *  Returns the row; call publishAnnouncement() for a live one. */
export async function createAnnouncement(args: {
  input: DraftInput
  actor: Actor
  partnerId: string | null
  publish: boolean
}): Promise<{ ok: true; row: AnnouncementRow } | { ok: false; error: string; status: number }> {
  const built = toRow(args.input)
  if (!built.ok) return { ok: false, error: built.error, status: 400 }
  const status: Status = !args.publish ? 'draft' : Date.parse(built.row.starts_at!) > Date.now() ? 'scheduled' : 'live'
  const { data, error } = await supabaseServer
    .from('announcements')
    .insert({ ...built.row, partner_id: args.partnerId, author_user_id: args.actor.userId, status })
    .select(COLS)
    .single()
  if (error || !data) return { ok: false, error: `could not save: ${error?.message ?? 'no row'}`, status: 500 }
  const row = data as AnnouncementRow
  await audit(row, args.actor, 'created')
  if (status !== 'draft') await audit(row, args.actor, status === 'live' ? 'published' : 'scheduled')
  return { ok: true, row }
}

type Change =
  | { action: 'update'; input: DraftInput }
  | { action: 'publish' }
  | { action: 'end' }
  | { action: 'withdraw' }
  | { action: 'extend'; endsAt: string }

/** Edit rules: draft and scheduled can change freely (they reach nobody
 *  yet). A live one can only have its end moved, be ended or withdrawn:
 *  its inbox items already went out with the old words. */
export async function changeAnnouncement(id: string, change: Change, actor: Actor, opts: { asAdminOverPartner?: boolean } = {}): Promise<{ ok: true; row: AnnouncementRow } | { ok: false; error: string; status: number }> {
  const current = await getAnnouncement(id)
  if (!current) return { ok: false, error: 'not found', status: 404 }
  const done = current.status === 'ended' || current.status === 'withdrawn'
  let patch: Partial<AnnouncementRow> = {}
  let action: AuditAction

  switch (change.action) {
    case 'update': {
      if (current.status !== 'draft' && current.status !== 'scheduled') return { ok: false, error: 'only drafts and scheduled announcements can be edited. Withdraw it and write a new one', status: 409 }
      const built = toRow(change.input)
      if (!built.ok) return { ok: false, error: built.error, status: 400 }
      patch = built.row
      // Moving a scheduled one's start into the past publishes it at the next sweep.
      action = 'updated'
      break
    }
    case 'publish': {
      if (current.status !== 'draft') return { ok: false, error: 'only a draft can be published', status: 409 }
      const now = Date.now()
      if (current.ends_at && Date.parse(current.ends_at) <= now) return { ok: false, error: 'its end time has passed. Edit it first', status: 409 }
      if (current.kind === 'maintenance' && current.window_starts_at && Date.parse(current.window_starts_at) - Math.max(now, Date.parse(current.starts_at)) < DAY) {
        return { ok: false, error: 'the banner must start at least 24 hours before the downtime. Edit it first', status: 409 }
      }
      patch = { status: Date.parse(current.starts_at) > now ? 'scheduled' : 'live' }
      action = patch.status === 'live' ? 'published' : 'scheduled'
      break
    }
    case 'extend': {
      if (current.status !== 'live' && current.status !== 'scheduled') return { ok: false, error: 'only a scheduled or live announcement can have its end moved', status: 409 }
      const t = Date.parse(change.endsAt)
      if (Number.isNaN(t) || t <= Date.now() || t <= Date.parse(current.starts_at)) return { ok: false, error: 'the new end must be in the future and after the start', status: 400 }
      patch = { ends_at: new Date(t).toISOString() }
      action = 'updated'
      break
    }
    case 'end': {
      if (current.status !== 'live') return { ok: false, error: 'only a live announcement can be ended', status: 409 }
      patch = { status: 'ended', ends_at: new Date().toISOString() }
      action = 'ended'
      break
    }
    case 'withdraw': {
      if (done) return { ok: false, error: 'it has already ended', status: 409 }
      patch = { status: 'withdrawn', withdrawn_at: new Date().toISOString(), withdrawn_by: actor.userId }
      action = opts.asAdminOverPartner ? 'removed_by_admin' : 'withdrawn'
      break
    }
  }

  const { data, error } = await supabaseServer
    .from('announcements')
    .update(patch)
    .eq('id', id)
    .eq('status', current.status) // lost a race with the sweep or another admin: try again
    .select(COLS)
    .maybeSingle()
  if (error) return { ok: false, error: `could not save: ${error.message}`, status: 500 }
  if (!data) return { ok: false, error: 'it changed while you were editing. Reload and try again', status: 409 }
  const row = data as AnnouncementRow
  await audit(row, actor, action)
  if (change.action === 'withdraw') await retractInbox(id)
  return { ok: true, row }
}

/** A withdrawn announcement leaves nothing behind: inbox items removed,
 *  emails not yet sent cancelled. Sent emails can't be recalled. */
async function retractInbox(id: string): Promise<void> {
  try {
    const { data: events } = await supabaseServer
      .from('notification_events')
      .select('id')
      .eq('subject_type', 'announcement')
      .eq('subject_id', id)
    const ids = (events ?? []).map((e) => e.id as string)
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      await supabaseServer.from('notifications').delete().in('event_id', chunk)
      await supabaseServer.from('notification_deliveries').update({ status: 'skipped' }).in('event_id', chunk).in('status', ['queued', 'scheduled'])
    }
  } catch (err) {
    console.error('[announcements] retract failed', id, err)
  }
}

// ── Publishing ───────────────────────────────────────────────

const BATCH = 500

/** Inbox items (and email, if set) to the audience, in each recipient's
 *  timezone for the maintenance window. Idempotent. */
export async function publishAnnouncement(id: string): Promise<{ recipients: number; emailed: number }> {
  const a = await getAnnouncement(id)
  if (!a || a.status !== 'live' || a.published_at) return { recipients: 0, emailed: 0 }
  if (!(await withoutSuspendedPartners([a])).length) return { recipients: 0, emailed: 0 } // retried once restored

  const members = await audienceMembers(a)
  const ids = members.map((m) => m.userId).sort()
  const tzBy = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 300) {
    for (const [k, v] of await userTimezones(ids.slice(i, i + 300))) tzBy.set(k, v)
  }
  const groups = new Map<string, string[]>()
  for (const uid of ids) {
    const tz = a.window_starts_at ? (tzBy.get(uid) ?? 'Europe/London') : 'any'
    if (!groups.has(tz)) groups.set(tz, [])
    groups.get(tz)!.push(uid)
  }

  let emailed = 0
  for (const [tz, list] of groups) {
    const payload: AnnouncementPayload = {
      announcementId: a.id,
      partnerId: a.partner_id,
      title: a.title,
      body: a.body,
      severity: a.severity,
      kind: a.kind,
      ctaLabel: a.cta_label,
      ctaUrl: a.cta_url,
      windowLabel: a.window_starts_at ? formatWindow(a.window_starts_at, a.window_ends_at, tz === 'any' ? 'Europe/London' : tz) : null,
    }
    for (let i = 0; i < list.length; i += BATCH) {
      const batch = list.slice(i, i + BATCH)
      const n = i / BATCH
      const base = { partnerId: a.partner_id, actorUserId: a.author_user_id, subject: { type: 'announcement', id: a.id }, payload }
      const inbox = await notify({
        ...base,
        eventKey: 'announcement.published',
        recipients: batch.map((userId) => ({ userId })),
        dedupeKey: `announcement.published:${a.id}:${tz}:${n}`,
      })
      if (inbox.error) throw new Error(`inbox fan-out: ${inbox.error}`)
      if (a.send_email) {
        const mail = await notify({
          ...base,
          eventKey: 'announcement.email',
          recipients: batch.map((userId) => ({ userId, channels: ['email'] })),
          dedupeKey: `announcement.email:${a.id}:${tz}:${n}`,
        })
        if (mail.error) throw new Error(`email fan-out: ${mail.error}`)
        emailed += batch.length
      }
    }
  }
  await supabaseServer.from('announcements').update({ published_at: new Date().toISOString() }).eq('id', a.id).is('published_at', null)
  return { recipients: ids.length, emailed }
}

export type AnnouncementSweep = { published: number; ended: number; failed: number }

/** From the every-minute dispatch sweep (11.4): scheduled ones whose start
 *  has come go live and are fanned out; live ones past their end end; a
 *  live one whose fan-out didn't finish is retried. */
export async function runAnnouncementSweep(now = new Date()): Promise<AnnouncementSweep> {
  const r: AnnouncementSweep = { published: 0, ended: 0, failed: 0 }
  const nowIso = now.toISOString()

  const { data: ended } = await supabaseServer
    .from('announcements')
    .update({ status: 'ended' })
    .in('status', ['scheduled', 'live'])
    .lte('ends_at', nowIso)
    .select(COLS)
  for (const row of (ended ?? []) as AnnouncementRow[]) {
    r.ended++
    await audit(row, null, 'ended')
  }

  const { data: due } = await supabaseServer
    .from('announcements')
    .update({ status: 'live' })
    .eq('status', 'scheduled')
    .lte('starts_at', nowIso)
    .select(COLS)
  for (const row of (due ?? []) as AnnouncementRow[]) await audit(row, null, 'published')

  const { data: pendingRows } = await supabaseServer
    .from('announcements')
    .select(COLS)
    .eq('status', 'live')
    .is('published_at', null)
    .order('starts_at')
    .limit(50)
  // Suspended programmes wait without blocking the others.
  const pending = (await withoutSuspendedPartners((pendingRows ?? []) as AnnouncementRow[])).slice(0, 5)
  for (const p of pending) {
    try {
      await publishAnnouncement(p.id as string)
      r.published++
    } catch (err) {
      r.failed++
      console.error('[announcements] publish failed, retried next sweep', p.id, err)
    }
  }
  return r
}
