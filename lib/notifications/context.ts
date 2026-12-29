import { supabaseServer } from '@/lib/supabase/server'
import { disciplines } from '@/lib/disciplines-data'

// Small lookups shared by the call sites that raise candidate events. Each
// one fails soft (returns nulls): a lookup problem must never stop a
// notification, let alone the business action behind it.

export type CandidateContext = {
  /** The partner whose branding and sender apply (Spec 23 decision 10). */
  partnerId: string | null
  portfolioId: string | null
  fullName: string | null
  firstName: string | null
}

export async function candidateContext(userId: string): Promise<CandidateContext> {
  const [portfolio, profile] = await Promise.all([
    supabaseServer.from('portfolio_profiles').select('id, provisioned_by_partner').eq('user_id', userId).maybeSingle(),
    supabaseServer.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
  ])
  const fullName = ((profile.data?.full_name as string | null) ?? '').trim() || null
  return {
    partnerId: (portfolio.data?.provisioned_by_partner as string | null) ?? null,
    portfolioId: (portfolio.data?.id as string | null) ?? null,
    fullName,
    firstName: fullName ? fullName.split(/\s+/)[0] : null,
  }
}

/** Candidate user ids for portfolio ids (credit ledger and entitlements key on portfolio). */
export async function userIdsForPortfolios(portfolioIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  if (!portfolioIds.length) return map
  const { data } = await supabaseServer.from('portfolio_profiles').select('id, user_id').in('id', [...new Set(portfolioIds)])
  for (const r of data ?? []) map.set(r.id as string, r.user_id as string)
  return map
}

export async function simulationTitle(slug: string): Promise<string> {
  const { data } = await supabaseServer.from('simulations').select('title').eq('slug', slug).maybeSingle()
  return (data?.title as string | null) ?? slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export const resultsPath = (slug: string, sessionId: string) =>
  `/simulate/${slug}/results?session_id=${encodeURIComponent(sessionId)}`

export const simulationPath = (slug: string) => `/simulate/${slug}`

/** Display name for a discipline stored as a slug or a name. */
export function disciplineLabel(value: string): string {
  const d = disciplines.find((x) => x.slug === value || x.name === value)
  return d?.name ?? value.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Admin user ids of a partner (user_roles role 'partner'). */
export async function partnerAdminUserIds(partnerId: string): Promise<string[]> {
  const { data } = await supabaseServer.from('user_roles').select('user_id').eq('role', 'partner').eq('partner_id', partnerId)
  return [...new Set((data ?? []).map((r) => r.user_id as string))]
}
