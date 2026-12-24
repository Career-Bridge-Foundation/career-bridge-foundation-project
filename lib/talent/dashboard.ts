import { supabaseServer } from '@/lib/supabase/server'
import { getVisibleDisciplines } from '@/lib/entitlement/visibleDisciplines'
import type { Discipline } from '@/types'

/**
 * Data for the talent Dashboard (/dashboard): the signed-in talent's own
 * activity plus the disciplines and simulations they can access.
 *
 * Service-role reads, every one keyed by `userId`, which the caller must take
 * from a verified session (supabase.auth.getUser()), never from input.
 * Discipline scoping reuses getVisibleDisciplines(), the same rule the
 * /simulations catalogue applies, so the Dashboard never shows more than the
 * catalogue does.
 */

export type SimulationState =
  | { kind: 'not_started' }
  | { kind: 'in_progress'; startedAt: string | null }
  | { kind: 'awaiting_result'; submittedAt: string | null }
  | { kind: 'evaluated'; band: string; evaluatedAt: string | null }

export type DashboardSimulation = {
  slug: string
  title: string
  discipline: string
  isPractice: boolean
  href: string
  state: SimulationState
}

export type DashboardDiscipline = Discipline & { simulations: DashboardSimulation[] }

export type RecentResult = {
  slug: string
  title: string
  band: string
  evaluatedAt: string | null
  href: string
}

export type TalentDashboard = {
  fullName: string | null
  profileIncomplete: boolean
  portfolio: { slug: string; isPublic: boolean } | null
  disciplines: DashboardDiscipline[]
  stats: {
    available: number
    started: number
    inProgress: number
    submitted: number
    evaluated: number
  }
  /** Count of each verdict band across this talent's latest results. */
  bands: Record<string, number>
  inProgress: DashboardSimulation[]
  recentResults: RecentResult[]
  unreadNotifications: number
}

/** evaluation_results can hold "Pass with Merit" (older label set) or "Merit". */
function normaliseBand(band: string): string {
  return band === 'Pass with Merit' ? 'Merit' : band
}

function simulationHref(slug: string, discipline: string, isPractice: boolean): string {
  // Same routing as components/simulation/SimulationCard.tsx.
  return isPractice ? `/practice/${slug}` : `/simulations/${discipline}/${slug}`
}

export async function getTalentDashboard(userId: string): Promise<TalentDashboard> {
  const visible = await getVisibleDisciplines()
  const disciplineSlugs = visible.disciplines.map((d) => d.slug)

  const [profileRes, portfolioRes, sessionsRes, evalsRes, catalogRes, unreadRes] = await Promise.all([
    supabaseServer.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
    supabaseServer
      .from('portfolio_profiles')
      .select('slug, is_public')
      .eq('user_id', userId)
      .maybeSingle(),
    supabaseServer
      .from('simulation_sessions')
      .select('id, simulation_slug, discipline, status, started_at, submitted_at')
      .eq('user_id', userId),
    supabaseServer
      .from('evaluation_results')
      .select('session_id, simulation_slug, verdict_band, evaluated_at')
      .eq('user_id', userId),
    disciplineSlugs.length
      ? supabaseServer
          .from('simulations_catalog')
          .select('slug, title, discipline, simulation_type, display_order')
          .eq('status', 'published')
          .in('discipline', disciplineSlugs)
          .order('display_order', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    supabaseServer
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', userId)
      .is('read_at', null)
      .is('archived_at', null),
  ])

  for (const [label, res] of [
    ['sessions', sessionsRes],
    ['evaluations', evalsRes],
    ['catalogue', catalogRes],
  ] as const) {
    if (res.error) throw new Error(`[dashboard] ${label}: ${res.error.message}`)
  }
  // Profile, portfolio and the unread count are nice-to-have: degrade, don't fail.
  if (unreadRes.error) console.error('[dashboard] unread count failed', unreadRes.error.message)

  const sessions = sessionsRes.data ?? []
  const evals = evalsRes.data ?? []
  const catalog = (catalogRes.data ?? []) as {
    slug: string
    title: string
    discipline: string
    simulation_type: string | null
  }[]

  // Latest evaluation per session.
  const evalBySession = new Map<string, (typeof evals)[number]>()
  for (const ev of evals) {
    if (!ev.session_id || !ev.verdict_band) continue
    const prev = evalBySession.get(ev.session_id as string)
    if (!prev || String(ev.evaluated_at) > String(prev.evaluated_at)) evalBySession.set(ev.session_id as string, ev)
  }

  // Latest session per simulation slug.
  const latestSession = new Map<string, (typeof sessions)[number]>()
  for (const s of sessions) {
    const prev = latestSession.get(s.simulation_slug as string)
    if (!prev || String(s.started_at) > String(prev.started_at)) latestSession.set(s.simulation_slug as string, s)
  }

  function stateFor(slug: string): SimulationState {
    const s = latestSession.get(slug)
    if (!s) return { kind: 'not_started' }
    const ev = evalBySession.get(s.id as string)
    if (ev) {
      return { kind: 'evaluated', band: normaliseBand(ev.verdict_band as string), evaluatedAt: (ev.evaluated_at as string | null) ?? null }
    }
    if (s.submitted_at) return { kind: 'awaiting_result', submittedAt: s.submitted_at as string }
    return { kind: 'in_progress', startedAt: (s.started_at as string | null) ?? null }
  }

  const titleBySlug = new Map<string, string>()
  const disciplines: DashboardDiscipline[] = visible.disciplines.map((d) => ({
    ...d,
    simulations: catalog
      .filter((c) => c.discipline === d.slug)
      .map((c) => {
        titleBySlug.set(c.slug, c.title)
        const isPractice = c.simulation_type === 'practice'
        return {
          slug: c.slug,
          title: c.title,
          discipline: c.discipline,
          isPractice,
          href: simulationHref(c.slug, c.discipline, isPractice),
          state: stateFor(c.slug),
        }
      }),
  }))

  const allSims = disciplines.flatMap((d) => d.simulations)
  const assessed = allSims.filter((s) => !s.isPractice)

  const bands: Record<string, number> = {}
  for (const s of assessed) {
    if (s.state.kind === 'evaluated') bands[s.state.band] = (bands[s.state.band] ?? 0) + 1
  }

  // Recent results across everything they've done, including simulations no
  // longer in their catalogue (access removed after completion).
  const recentResults: RecentResult[] = sessions
    .map((s) => {
      const ev = evalBySession.get(s.id as string)
      if (!ev) return null
      const slug = s.simulation_slug as string
      const discipline = (s.discipline as string | null) ?? ''
      return {
        slug,
        title: titleBySlug.get(slug) ?? slug.replace(/-/g, ' '),
        band: normaliseBand(ev.verdict_band as string),
        evaluatedAt: (ev.evaluated_at as string | null) ?? null,
        href: simulationHref(slug, discipline, false),
      }
    })
    .filter((r): r is RecentResult => r !== null)
    .sort((a, b) => String(b.evaluatedAt).localeCompare(String(a.evaluatedAt)))
    .slice(0, 5)

  const fullName = (profileRes.data?.full_name as string | null) ?? null
  const trimmed = fullName?.trim() ?? ''

  return {
    fullName,
    profileIncomplete: trimmed === '' || trimmed === 'Career Bridge Candidate',
    portfolio: portfolioRes.data
      ? { slug: portfolioRes.data.slug as string, isPublic: !!portfolioRes.data.is_public }
      : null,
    disciplines,
    stats: {
      available: assessed.length,
      started: assessed.filter((s) => s.state.kind !== 'not_started').length,
      inProgress: assessed.filter((s) => s.state.kind === 'in_progress').length,
      submitted: assessed.filter((s) => s.state.kind === 'awaiting_result' || s.state.kind === 'evaluated').length,
      evaluated: assessed.filter((s) => s.state.kind === 'evaluated').length,
    },
    bands,
    inProgress: assessed.filter((s) => s.state.kind === 'in_progress'),
    recentResults,
    unreadNotifications: unreadRes.count ?? 0,
  }
}
