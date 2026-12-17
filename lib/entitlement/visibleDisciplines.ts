import { getCurrentUserRole } from '@/lib/auth/permissions'
import { disciplines } from '@/lib/disciplines-data'
import { getPartnerDisciplineRange } from '@/lib/partners/disciplineRange'
import { supabaseServer } from '@/lib/supabase/server'
import type { Discipline } from '@/types'

export type VisibleDisciplines = {
  /** True when the list was narrowed to a partner candidate's programme. */
  scoped: boolean
  disciplines: Discipline[]
}

/**
 * The disciplines the current visitor may see in the catalogue.
 *
 * Signed-out visitors, staff and candidates with no partner see everything.
 * A partner's candidate sees only:
 *   - disciplines assigned to a partner they belong to
 *   - disciplines they hold an active grant for
 *   - disciplines where they have an unlocked, unsubmitted simulation. The
 *     catalogue is the only way back to one, and candidates are promised they
 *     can finish it after access is removed. It drops off once submitted.
 *
 * Throws on DB error, so callers never fall back to the full list.
 */
export async function getVisibleDisciplines(): Promise<VisibleDisciplines> {
  const everything: VisibleDisciplines = { scoped: false, disciplines }

  const ctx = await getCurrentUserRole()
  if (!ctx || ctx.role !== 'candidate') return everything

  const { data: profile, error: profileErr } = await supabaseServer
    .from('portfolio_profiles')
    .select('id, provisioned_by_partner')
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (profileErr) throw profileErr
  if (!profile) return everything

  const [{ data: ents, error: entErr }, { data: open, error: openErr }] = await Promise.all([
    supabaseServer
      .from('candidate_entitlements')
      .select('discipline, granted_by_partner')
      .eq('candidate_id', profile.id)
      .is('revoked_at', null),
    supabaseServer
      .from('simulation_activations')
      .select('simulation_id')
      .eq('candidate_id', profile.id)
      .is('completed_at', null),
  ])
  if (entErr) throw entErr
  if (openErr) throw openErr

  const partnerIds = new Set<string>()
  if (profile.provisioned_by_partner) partnerIds.add(profile.provisioned_by_partner as string)
  for (const e of ents ?? []) if (e.granted_by_partner) partnerIds.add(e.granted_by_partner as string)
  if (partnerIds.size === 0) return everything

  const slugs = new Set<string>((ents ?? []).map((e) => e.discipline as string))

  const ranges = await Promise.all([...partnerIds].map((id) => getPartnerDisciplineRange(id)))
  for (const range of ranges) for (const slug of range.slugs) slugs.add(slug)

  const openSimIds = [...new Set((open ?? []).map((a) => a.simulation_id as string))]
  if (openSimIds.length) {
    const { data: sims, error: simErr } = await supabaseServer
      .from('simulations')
      .select('discipline')
      .in('id', openSimIds)
    if (simErr) throw simErr
    for (const s of sims ?? []) if (s.discipline) slugs.add(s.discipline as string)
  }

  return { scoped: true, disciplines: disciplines.filter((d) => slugs.has(d.slug)) }
}
