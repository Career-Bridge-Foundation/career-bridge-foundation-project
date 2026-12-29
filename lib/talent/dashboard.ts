import { supabaseServer } from '@/lib/supabase/server'
import { getVisibleDisciplines } from '@/lib/entitlement/visibleDisciplines'
import type { Discipline, Simulation } from '@/types'

/**
 * Data for the talent Dashboard (/dashboard): what to do next, not a catalogue.
 *
 * SIZE RULE: nothing here may grow with the number of published simulations.
 * Every catalogue read is either a count or limited to the few rows on screen;
 * browsing belongs to the discipline pages. History reads are the talent's own
 * rows, newest first, capped at HISTORY_LIMIT.
 *
 * Service-role reads, every one keyed by `userId`, which the caller must take
 * from a verified session (supabase.auth.getUser()), never from input.
 * Discipline scoping reuses getVisibleDisciplines(), the same rule the
 * /simulations catalogue applies.
 */

const HISTORY_LIMIT = 500
const MAX_OPEN = 10
const MAX_SUGGESTIONS = 3
const MAX_DISCIPLINES = 6
const MAX_RESULTS = 4
const MAX_AWAITING = 3

const CARD_COLUMNS =
  'id, slug, title, company, industry, type, difficulty, time, description, discipline, simulation_type'

export type OpenSimulation = {
  slug: string
  title: string
  company: string | null
  disciplineName: string | null
  href: string
  /** 'unlocked' = credit already used, but no work saved yet. */
  kind: 'in_progress' | 'unlocked'
  since: string | null
}

export type DashboardDiscipline = {
  slug: string
  name: string
  href: string
  /** Published simulations; an estimate once the catalogue is very large. Null if unknown. */
  available: number | null
  completed: number
}

export type DashboardResult = {
  key: string
  title: string
  href: string
  band: string
  evaluatedAt: string | null
}

export type AwaitingResult = { key: string; title: string; submittedAt: string | null }

export type TalentDashboard = {
  fullName: string | null
  profileIncomplete: boolean
  portfolio: { isPublic: boolean } | null
  /** Unfinished attempts, most recent first. */
  open: OpenSimulation[]
  openCount: number
  suggestions: { discipline: { name: string; href: string }; simulations: Simulation[] } | null
  disciplines: DashboardDiscipline[]
  /** Every discipline this talent can see, including any not listed above. */
  totalDisciplines: number
  awaiting: AwaitingResult[]
  awaitingCount: number
  recentResults: DashboardResult[]
  completedCount: number
  /** Count of each verdict band across the latest result per simulation. */
  bands: Record<string, number>
}

type CatalogRow = {
  id: string
  slug: string
  title: string
  company: string | null
  discipline: string | null
}

/** evaluation_results can hold "Pass with Merit" (older label set) or "Merit". */
function normaliseBand(band: string): string {
  return band === 'Pass with Merit' ? 'Merit' : band
}

/** Older sessions stored the discipline's name ("Product Management"), not its slug. */
function disciplineSlug(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, '-')
}

function titleFromSlug(slug: string): string {
  const words = slug.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export async function getTalentDashboard(userId: string): Promise<TalentDashboard> {
  // ── 1. The talent and their own history ──────────────────────────────────
  const [visible, profileRes, portfolioRes, sessionsRes, evalsRes] = await Promise.all([
    getVisibleDisciplines(),
    supabaseServer.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
    supabaseServer.from('portfolio_profiles').select('id, is_public').eq('user_id', userId).maybeSingle(),
    supabaseServer
      .from('simulation_sessions')
      .select('id, simulation_slug, discipline, status, started_at, submitted_at')
      .eq('user_id', userId)
      .order('started_at', { ascending: false })
      .limit(HISTORY_LIMIT),
    supabaseServer
      .from('evaluation_results')
      .select('session_id, simulation_slug, verdict_band, evaluated_at')
      .eq('user_id', userId)
      .not('verdict_band', 'is', null)
      .order('evaluated_at', { ascending: false })
      .limit(HISTORY_LIMIT),
  ])
  if (sessionsRes.error) throw new Error(`[dashboard] sessions: ${sessionsRes.error.message}`)
  if (evalsRes.error) throw new Error(`[dashboard] evaluations: ${evalsRes.error.message}`)
  if (portfolioRes.error) throw new Error(`[dashboard] portfolio: ${portfolioRes.error.message}`)
  if (profileRes.error) console.error('[dashboard] profile failed', profileRes.error.message)

  const sessions = sessionsRes.data ?? []
  const evals = evalsRes.data ?? []
  const portfolio = portfolioRes.data

  // ── 2. What they can start, and what they've already unlocked ────────────
  const [entsRes, activationsRes] = portfolio
    ? await Promise.all([
        supabaseServer
          .from('candidate_entitlements')
          .select('discipline')
          .eq('candidate_id', portfolio.id)
          .is('revoked_at', null),
        supabaseServer
          .from('simulation_activations')
          .select('simulation_id, activated_at')
          .eq('candidate_id', portfolio.id)
          .is('completed_at', null)
          .order('activated_at', { ascending: false })
          .limit(50),
      ])
    : [null, null]
  if (entsRes?.error) console.error('[dashboard] entitlements failed', entsRes.error.message)
  if (activationsRes?.error) console.error('[dashboard] activations failed', activationsRes.error.message)

  const entitled = new Set((entsRes?.data ?? []).map((e) => e.discipline as string))
  const activations = activationsRes?.data ?? []

  // Rows are newest first, so the first one seen per simulation is current.
  const latestSession = new Map<string, (typeof sessions)[number]>()
  for (const s of sessions) {
    const slug = s.simulation_slug as string
    if (!latestSession.has(slug)) latestSession.set(slug, s)
  }
  const latestEval = new Map<string, (typeof evals)[number]>()
  for (const e of evals) {
    const slug = e.simulation_slug as string
    if (!latestEval.has(slug)) latestEval.set(slug, e)
  }

  const evaluatedSessions = new Set(evals.map((e) => e.session_id as string))
  const unfinished = sessions.filter((s) => s.status === 'in_progress' && !evaluatedSessions.has(s.id as string))
  const awaiting = [...latestSession.values()].filter(
    (s) => s.status === 'submitted' && !evaluatedSessions.has(s.id as string),
  )
  const results = [...latestEval.values()]

  // ── 3. Catalogue details for only the rows on screen ─────────────────────
  const available = visible.disciplines.filter((d) => d.status === 'available' && d.href)
  const activityOrder = [...new Set(sessions.map((s) => disciplineSlug(s.discipline as string | null)))]
  const rank = (d: Discipline) => {
    const i = activityOrder.indexOf(d.slug)
    return i === -1 ? activityOrder.length : i
  }
  const ordered = [...available].sort((a, b) => rank(a) - rank(b))
  const shown = ordered.slice(0, MAX_DISCIPLINES)

  const shownSlugs = [
    ...new Set(
      [
        ...unfinished.slice(0, MAX_OPEN),
        ...awaiting.slice(0, MAX_AWAITING),
        ...results.slice(0, MAX_RESULTS),
      ].map((r) => r.simulation_slug as string),
    ),
  ]
  const activationIds = [...new Set(activations.map((a) => a.simulation_id as string))]

  const [bySlugRes, byIdRes, counts, suggestions] = await Promise.all([
    shownSlugs.length
      ? supabaseServer.from('simulations_catalog').select('id, slug, title, company, discipline').in('slug', shownSlugs)
      : null,
    activationIds.length
      ? supabaseServer
          .from('simulations_catalog')
          .select('id, slug, title, company, discipline')
          .eq('status', 'published')
          .in('id', activationIds)
      : null,
    Promise.all(shown.map((d) => countPublished(d.slug))),
    getSuggestions(
      ordered.filter((d) => entitled.has(d.slug)),
      new Set(latestSession.keys()),
      new Set(activationIds),
    ),
  ])
  if (bySlugRes?.error) console.error('[dashboard] titles failed', bySlugRes.error.message)
  if (byIdRes?.error) console.error('[dashboard] unlocked titles failed', byIdRes.error.message)

  const bySlug = new Map(((bySlugRes?.data ?? []) as CatalogRow[]).map((c) => [c.slug, c]))
  const byId = new Map(((byIdRes?.data ?? []) as CatalogRow[]).map((c) => [c.id, c]))
  const titleOf = (slug: string) => bySlug.get(slug)?.title ?? titleFromSlug(slug)
  const nameOf = (value: string | null | undefined) =>
    visible.disciplines.find((d) => d.slug === disciplineSlug(value))?.name ?? null

  // ── 4. Unfinished work: saved attempts, then unlocked but not yet begun ──
  const open: OpenSimulation[] = []
  const openSlugs = new Set<string>()
  for (const s of unfinished) {
    const slug = s.simulation_slug as string
    if (openSlugs.has(slug)) continue
    openSlugs.add(slug)
    open.push({
      slug,
      title: titleOf(slug),
      company: bySlug.get(slug)?.company ?? null,
      disciplineName: nameOf(bySlug.get(slug)?.discipline ?? (s.discipline as string | null)),
      href: `/simulate/${slug}`,
      kind: 'in_progress',
      since: (s.started_at as string | null) ?? null,
    })
  }
  for (const a of activations) {
    const sim = byId.get(a.simulation_id as string)
    if (!sim || openSlugs.has(sim.slug)) continue
    // Already worked on since it was unlocked: the row was just never closed.
    const last = latestSession.get(sim.slug)
    if (last && Date.parse(last.started_at as string) >= Date.parse(a.activated_at as string)) continue
    openSlugs.add(sim.slug)
    open.push({
      slug: sim.slug,
      title: sim.title,
      company: sim.company,
      disciplineName: nameOf(sim.discipline),
      href: `/simulate/${sim.slug}`,
      kind: 'unlocked',
      since: (a.activated_at as string | null) ?? null,
    })
  }

  // ── 5. Progress ──────────────────────────────────────────────────────────
  const disciplineBySession = new Map(sessions.map((s) => [s.id as string, disciplineSlug(s.discipline as string | null)]))
  const completedByDiscipline = new Map<string, number>()
  const bands: Record<string, number> = {}
  for (const e of results) {
    const slug = disciplineBySession.get(e.session_id as string)
    if (slug) completedByDiscipline.set(slug, (completedByDiscipline.get(slug) ?? 0) + 1)
    const band = normaliseBand(e.verdict_band as string)
    bands[band] = (bands[band] ?? 0) + 1
  }

  const fullName = (profileRes.data?.full_name as string | null) ?? null
  const trimmed = fullName?.trim() ?? ''

  return {
    fullName,
    profileIncomplete: !profileRes.error && (trimmed === '' || trimmed === 'Career Bridge Candidate'),
    portfolio: portfolio ? { isPublic: !!portfolio.is_public } : null,
    open: open.slice(0, MAX_OPEN),
    openCount: open.length,
    suggestions,
    disciplines: shown.map((d, i) => ({
      slug: d.slug,
      name: d.name,
      href: d.href!,
      available: counts[i],
      completed: completedByDiscipline.get(d.slug) ?? 0,
    })),
    totalDisciplines: visible.disciplines.length,
    awaiting: awaiting.slice(0, MAX_AWAITING).map((s) => ({
      key: s.id as string,
      title: titleOf(s.simulation_slug as string),
      submittedAt: (s.submitted_at as string | null) ?? null,
    })),
    awaitingCount: awaiting.length,
    recentResults: results.slice(0, MAX_RESULTS).map((e) => ({
      key: e.session_id as string,
      title: titleOf(e.simulation_slug as string),
      href: `/simulate/${e.simulation_slug}/results?session_id=${encodeURIComponent(e.session_id as string)}`,
      band: normaliseBand(e.verdict_band as string),
      evaluatedAt: (e.evaluated_at as string | null) ?? null,
    })),
    completedCount: results.length,
    bands,
  }
}

/**
 * Published simulations in a discipline. 'estimated' is exact for small counts
 * and uses the query planner's figure for huge ones, so it never scans a huge table.
 */
async function countPublished(discipline: string): Promise<number | null> {
  const { count, error } = await supabaseServer
    .from('simulations_catalog')
    .select('id', { count: 'estimated', head: true })
    .eq('status', 'published')
    .eq('discipline', discipline)
    .or('simulation_type.is.null,simulation_type.neq.practice')
  if (error) {
    console.error('[dashboard] count failed', discipline, error.message)
    return null
  }
  return count
}

/**
 * The next few simulations the talent hasn't touched, from the discipline they
 * used most recently, moving on to the next one if they've finished it.
 */
async function getSuggestions(
  candidates: Discipline[],
  attemptedSlugs: Set<string>,
  unlockedIds: Set<string>,
): Promise<TalentDashboard['suggestions']> {
  for (const d of candidates.slice(0, 3)) {
    const { data, error } = await supabaseServer
      .from('simulations_catalog')
      .select(CARD_COLUMNS)
      .eq('status', 'published')
      .eq('discipline', d.slug)
      .or('simulation_type.is.null,simulation_type.neq.practice')
      .order('display_order', { ascending: true })
      // Enough rows to still have MAX_SUGGESTIONS left after dropping attempted ones.
      .limit(attemptedSlugs.size + unlockedIds.size + MAX_SUGGESTIONS)
    if (error) {
      console.error('[dashboard] suggestions failed', d.slug, error.message)
      return null
    }
    const simulations = (data ?? [])
      .filter((s) => !attemptedSlugs.has(s.slug as string) && !unlockedIds.has(s.id as string))
      .slice(0, MAX_SUGGESTIONS)
      .map((s) => ({
        ...s,
        simulation_uuid: s.id,
        simulation_type: s.simulation_type ?? 'assessed',
      })) as Simulation[]
    if (simulations.length) return { discipline: { name: d.name, href: d.href! }, simulations }
  }
  return null
}
