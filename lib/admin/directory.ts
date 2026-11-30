import 'server-only'
import type { User } from '@supabase/supabase-js'
import { supabaseServer } from '@/lib/supabase/server'

/**
 * Admin-side read models: the full user directory (every auth user joined with
 * their role, profile, partner link and simulation activity) and the
 * platform-wide analytics built on top of it.
 *
 * Everything here uses the service-role client and must only ever be called
 * from code that has already passed requireAdmin()/requireSuperAdmin().
 *
 * Volumes are small (hundreds of rows), so we load each table once and
 * aggregate in memory. fetchAll() pages past PostgREST's 1000-row cap so the
 * numbers stay correct as the platform grows.
 */

const PAGE = 1000

export async function fetchAll<T = Record<string, unknown>>(
  table: string,
  select: string,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseServer
      .from(table)
      .select(select)
      .range(from, from + PAGE - 1)
    if (error) {
      // A missing/renamed table must not take down the whole admin dashboard.
      console.warn(`[admin/directory] ${table}: ${error.message}`)
      return out
    }
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < PAGE) return out
  }
}

export async function listAllAuthUsers(): Promise<User[]> {
  const out: User[] = []
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseServer.auth.admin.listUsers({ page, perPage: PAGE })
    if (error) throw new Error(`listUsers failed: ${error.message}`)
    out.push(...data.users)
    if (data.users.length < PAGE) return out
  }
}

export function isBanned(u: Pick<User, 'banned_until'>): boolean {
  const until = (u as { banned_until?: string | null }).banned_until
  return !!until && new Date(until).getTime() > Date.now()
}

export type DirectoryUser = {
  id: string
  email: string
  fullName: string | null
  role: string
  partnerId: string | null
  partnerName: string | null
  createdAt: string
  lastSignInAt: string | null
  emailConfirmed: boolean
  suspended: boolean
  sessions: number
  inProgress: number
  results: number
  bestVerdict: string | null
  lastActivityAt: string | null
  portfolioSlug: string | null
  portfolioPublic: boolean
  credentials: number
}

type RoleRow = { user_id: string; role: string; partner_id: string | null }
type ProfileRow = { id: string; full_name: string | null }
type SessionRow = { user_id: string; status: string; simulation_slug: string; started_at: string | null; updated_at: string | null }
type ResultRow = { user_id: string; verdict_band: string | null; overall_score: number | null; evaluated_at: string | null; simulation_slug: string | null }
type PortfolioRow = { id: string; user_id: string; slug: string | null; is_public: boolean | null; provisioned_by_partner: string | null }
type PartnerRow = { id: string; name: string; status: string; created_at: string; subdomain: string | null; contact_email: string | null }
type CredentialRow = { candidate_user_id: string; partner_id: string | null; status: string | null; issued_at: string | null }

const VERDICT_ORDER = ['Distinction', 'Merit', 'Pass', 'Borderline', 'Did Not Pass']
const rank = (b: string | null) => (b ? VERDICT_ORDER.length - VERDICT_ORDER.indexOf(b) : 0)

export async function loadDirectory() {
  const [users, roles, profiles, sessions, results, portfolios, partners, credentials] = await Promise.all([
    listAllAuthUsers(),
    fetchAll<RoleRow>('user_roles', 'user_id, role, partner_id'),
    fetchAll<ProfileRow>('profiles', 'id, full_name'),
    fetchAll<SessionRow>('simulation_sessions', 'user_id, status, simulation_slug, started_at, updated_at'),
    fetchAll<ResultRow>('evaluation_results', 'user_id, verdict_band, overall_score, evaluated_at, simulation_slug'),
    fetchAll<PortfolioRow>('portfolio_profiles', 'id, user_id, slug, is_public, provisioned_by_partner'),
    fetchAll<PartnerRow>('partners', 'id, name, status, created_at, subdomain, contact_email'),
    fetchAll<CredentialRow>('credential_issuances', 'candidate_user_id, partner_id, status, issued_at'),
  ])

  const roleBy = new Map(roles.map(r => [r.user_id, r]))
  const nameBy = new Map(profiles.map(p => [p.id, p.full_name]))
  const partnerBy = new Map(partners.map(p => [p.id, p]))
  const portfolioBy = new Map(portfolios.map(p => [p.user_id, p]))

  const sessAgg = new Map<string, { n: number; open: number; last: string | null }>()
  for (const s of sessions) {
    const a = sessAgg.get(s.user_id) ?? { n: 0, open: 0, last: null }
    a.n++
    if (s.status === 'in_progress') a.open++
    const t = s.updated_at ?? s.started_at
    if (t && (!a.last || t > a.last)) a.last = t
    sessAgg.set(s.user_id, a)
  }
  const resAgg = new Map<string, { n: number; best: string | null; last: string | null }>()
  for (const r of results) {
    const a = resAgg.get(r.user_id) ?? { n: 0, best: null, last: null }
    a.n++
    if (rank(r.verdict_band) > rank(a.best)) a.best = r.verdict_band
    if (r.evaluated_at && (!a.last || r.evaluated_at > a.last)) a.last = r.evaluated_at
    resAgg.set(r.user_id, a)
  }
  const credCount = new Map<string, number>()
  for (const c of credentials) credCount.set(c.candidate_user_id, (credCount.get(c.candidate_user_id) ?? 0) + 1)

  const directory: DirectoryUser[] = users.map(u => {
    const role = roleBy.get(u.id)
    const portfolio = portfolioBy.get(u.id)
    const s = sessAgg.get(u.id)
    const r = resAgg.get(u.id)
    // Candidates aren't linked via user_roles.partner_id — their partner is
    // whoever provisioned their portfolio.
    const partnerId = role?.partner_id ?? portfolio?.provisioned_by_partner ?? null
    const meta = (u.user_metadata ?? {}) as { full_name?: string; name?: string }
    const lastActivity = [s?.last, r?.last].filter(Boolean).sort().pop() ?? null
    return {
      id: u.id,
      email: u.email ?? '',
      fullName: nameBy.get(u.id) ?? meta.full_name ?? meta.name ?? null,
      role: role?.role ?? 'candidate',
      partnerId,
      partnerName: partnerId ? partnerBy.get(partnerId)?.name ?? null : null,
      createdAt: u.created_at,
      lastSignInAt: u.last_sign_in_at ?? null,
      emailConfirmed: !!u.email_confirmed_at,
      suspended: isBanned(u),
      sessions: s?.n ?? 0,
      inProgress: s?.open ?? 0,
      results: r?.n ?? 0,
      bestVerdict: r?.best ?? null,
      lastActivityAt: lastActivity,
      portfolioSlug: portfolio?.slug ?? null,
      portfolioPublic: !!portfolio?.is_public,
      credentials: credCount.get(u.id) ?? 0,
    }
  })

  directory.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { directory, partners, sessions, results, portfolios, credentials }
}

// ── Analytics ────────────────────────────────────────────────────────────────

type EntitlementRow = { candidate_id: string; granted_by_partner: string; revoked_at: string | null }
type LedgerRow = { partner_id: string | null; delta: number }
type TxRow = { partner_id: string | null; net_received: number | null; gross_amount: number | null; settlement_currency: string | null; presentment_currency: string | null; created_at: string }
type PurchaseRow = { amount_paid: number | null; currency: string | null; status: string | null }

const DAY = 24 * 60 * 60 * 1000

function dailySeries(dates: (string | null | undefined)[], days: number) {
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const start = today.getTime() - (days - 1) * DAY
  const buckets = Array.from({ length: days }, (_, i) => ({
    date: new Date(start + i * DAY).toISOString().slice(0, 10),
    value: 0,
  }))
  for (const d of dates) {
    if (!d) continue
    const idx = Math.floor((new Date(d).getTime() - start) / DAY)
    if (idx >= 0 && idx < days) buckets[idx].value++
  }
  return buckets
}

export type PartnerStats = {
  id: string
  name: string
  status: string
  subdomain: string | null
  contactEmail: string | null
  createdAt: string
  staff: number
  candidates: number
  candidatesWithResults: number
  creditsIssued: number
  creditsUsed: number
  revenueNet: number
}

export async function loadAnalytics() {
  const { directory, partners, sessions, results, portfolios, credentials } = await loadDirectory()
  const [entitlements, ledger, txs, purchases, practiceRuns, simulations, waitlist] = await Promise.all([
    fetchAll<EntitlementRow>('candidate_entitlements', 'candidate_id, granted_by_partner, revoked_at'),
    fetchAll<LedgerRow>('credit_ledger', 'partner_id, delta'),
    fetchAll<TxRow>('pack_transactions', 'partner_id, net_received, gross_amount, settlement_currency, presentment_currency, created_at'),
    fetchAll<PurchaseRow>('purchases', 'amount_paid, currency, status'),
    fetchAll<{ created_at: string }>('practice_runs', 'created_at'),
    fetchAll<{ slug: string; title: string | null; status: string }>('simulations', 'slug, title, status'),
    fetchAll<{ id: string }>('waitlist_signups', 'id'),
  ])

  const now = Date.now()
  const within = (d: string | null, days: number) => !!d && now - new Date(d).getTime() <= days * DAY

  // ── Users ──
  const byRole: Record<string, number> = {}
  for (const u of directory) byRole[u.role] = (byRole[u.role] ?? 0) + 1
  const candidates = directory.filter(u => u.role === 'candidate')
  const users = {
    total: directory.length,
    byRole,
    new7: directory.filter(u => within(u.createdAt, 7)).length,
    new30: directory.filter(u => within(u.createdAt, 30)).length,
    active7: directory.filter(u => within(u.lastSignInAt, 7)).length,
    active30: directory.filter(u => within(u.lastSignInAt, 30)).length,
    neverSignedIn: directory.filter(u => !u.lastSignInAt).length,
    unconfirmed: directory.filter(u => !u.emailConfirmed).length,
    suspended: directory.filter(u => u.suspended).length,
    signups30: dailySeries(directory.map(u => u.createdAt), 30),
  }

  // ── Candidate funnel ──
  const funnel = {
    candidates: candidates.length,
    withPortfolio: candidates.filter(u => u.portfolioSlug).length,
    started: candidates.filter(u => u.sessions > 0).length,
    withResults: candidates.filter(u => u.results > 0).length,
    startedNoResults: candidates.filter(u => u.sessions > 0 && u.results === 0).length,
    neverStarted: candidates.filter(u => u.sessions === 0).length,
    withCredentials: candidates.filter(u => u.credentials > 0).length,
    publicPortfolios: candidates.filter(u => u.portfolioPublic).length,
  }

  // ── Simulation activity ──
  const sessionsByStatus: Record<string, number> = {}
  for (const s of sessions) sessionsByStatus[s.status] = (sessionsByStatus[s.status] ?? 0) + 1
  const verdicts: Record<string, number> = {}
  for (const r of results) if (r.verdict_band) verdicts[r.verdict_band] = (verdicts[r.verdict_band] ?? 0) + 1
  const scored = results.filter(r => typeof r.overall_score === 'number')
  const avgScore = scored.length ? Math.round(scored.reduce((a, r) => a + (r.overall_score ?? 0), 0) / scored.length) : null
  const passing = (verdicts.Distinction ?? 0) + (verdicts.Merit ?? 0) + (verdicts.Pass ?? 0)

  const titleBy = new Map(simulations.map(s => [s.slug, s.title ?? s.slug]))
  const perSim = new Map<string, { attempts: number; results: number; pass: number; scoreSum: number; scored: number }>()
  for (const s of sessions) {
    const a = perSim.get(s.simulation_slug) ?? { attempts: 0, results: 0, pass: 0, scoreSum: 0, scored: 0 }
    a.attempts++
    perSim.set(s.simulation_slug, a)
  }
  for (const r of results) {
    if (!r.simulation_slug) continue
    const a = perSim.get(r.simulation_slug) ?? { attempts: 0, results: 0, pass: 0, scoreSum: 0, scored: 0 }
    a.results++
    if (r.verdict_band && ['Distinction', 'Merit', 'Pass'].includes(r.verdict_band)) a.pass++
    if (typeof r.overall_score === 'number') { a.scoreSum += r.overall_score; a.scored++ }
    perSim.set(r.simulation_slug, a)
  }
  const topSimulations = [...perSim.entries()]
    .map(([slug, a]) => ({
      slug,
      title: titleBy.get(slug) ?? slug,
      attempts: a.attempts,
      results: a.results,
      passRate: a.results ? Math.round((a.pass / a.results) * 100) : null,
      avgScore: a.scored ? Math.round(a.scoreSum / a.scored) : null,
    }))
    .sort((a, b) => b.attempts - a.attempts)

  const simsByStatus: Record<string, number> = {}
  for (const s of simulations) simsByStatus[s.status] = (simsByStatus[s.status] ?? 0) + 1

  const activity = {
    sessions: sessions.length,
    sessionsByStatus,
    results: results.length,
    verdicts,
    avgScore,
    passRate: results.length ? Math.round((passing / results.length) * 100) : null,
    completionRate: sessions.length ? Math.round(((sessionsByStatus.evaluated ?? 0) / sessions.length) * 100) : null,
    practiceRuns: practiceRuns.length,
    credentials: credentials.length,
    sessions30: dailySeries(sessions.map(s => s.started_at), 30),
    results30: dailySeries(results.map(r => r.evaluated_at), 30),
    topSimulations,
    simulations: simulations.length,
    simsByStatus,
  }

  // ── Partners ──
  const portfolioUser = new Map(portfolios.map(p => [p.id, p.user_id]))
  const resultsUsers = new Set(directory.filter(u => u.results > 0).map(u => u.id))
  const partnerStats: PartnerStats[] = partners.map(p => {
    const candUsers = new Set<string>()
    for (const e of entitlements) {
      if (e.granted_by_partner === p.id && !e.revoked_at) {
        const uid = portfolioUser.get(e.candidate_id)
        if (uid) candUsers.add(uid)
      }
    }
    for (const pf of portfolios) if (pf.provisioned_by_partner === p.id) candUsers.add(pf.user_id)
    const led = ledger.filter(l => l.partner_id === p.id)
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      subdomain: p.subdomain,
      contactEmail: p.contact_email,
      createdAt: p.created_at,
      staff: directory.filter(u => u.partnerId === p.id && (u.role === 'partner' || u.role === 'mentor')).length,
      candidates: candUsers.size,
      candidatesWithResults: [...candUsers].filter(id => resultsUsers.has(id)).length,
      creditsIssued: led.filter(l => l.delta > 0).reduce((a, l) => a + l.delta, 0),
      creditsUsed: -led.filter(l => l.delta < 0).reduce((a, l) => a + l.delta, 0),
      revenueNet: txs.filter(t => t.partner_id === p.id).reduce((a, t) => a + (t.net_received ?? 0), 0),
    }
  }).sort((a, b) => b.candidates - a.candidates)

  const partnerSummary = {
    total: partners.length,
    byStatus: partners.reduce<Record<string, number>>((acc, p) => { acc[p.status] = (acc[p.status] ?? 0) + 1; return acc }, {}),
    stats: partnerStats,
  }

  // ── Revenue (minor units, grouped by currency) ──
  const revenueByCurrency: Record<string, { gross: number; net: number; count: number }> = {}
  for (const t of txs) {
    const cur = (t.settlement_currency ?? t.presentment_currency ?? 'gbp').toUpperCase()
    const r = revenueByCurrency[cur] ?? { gross: 0, net: 0, count: 0 }
    r.gross += t.gross_amount ?? 0
    r.net += t.net_received ?? 0
    r.count++
    revenueByCurrency[cur] = r
  }
  for (const p of purchases.filter(p => (p.status ?? 'completed') !== 'failed')) {
    const cur = (p.currency ?? 'gbp').toUpperCase()
    const r = revenueByCurrency[cur] ?? { gross: 0, net: 0, count: 0 }
    r.gross += p.amount_paid ?? 0
    r.net += p.amount_paid ?? 0
    r.count++
    revenueByCurrency[cur] = r
  }

  return {
    generatedAt: new Date().toISOString(),
    users,
    funnel,
    activity,
    partners: partnerSummary,
    revenue: { byCurrency: revenueByCurrency, packTransactions: txs.length, directPurchases: purchases.length },
    waitlist: waitlist.length,
    directory,
  }
}

export type Analytics = Awaited<ReturnType<typeof loadAnalytics>>
