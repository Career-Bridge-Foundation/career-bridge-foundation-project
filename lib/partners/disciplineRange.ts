import { supabaseServer } from '@/lib/supabase/server'
import { grantableDisciplines } from '@/lib/disciplines-data'
import type { Discipline } from '@/types'

// ─────────────────────────────────────────────────────────────────────────────
// Partner discipline range (Spec 20).
//
// A partner may only grant the disciplines a super-admin has assigned to it
// (partner_disciplines). ZERO active rows ⇒ NO disciplines — the partner can't
// provision anyone until at least one is assigned. (This used to mean
// "unrestricted"; the comment in 20261102_001_partner_disciplines.sql
// predates the change.)
//
// Every grant path (invite minting, redemption, mentor preview grants,
// candidate discipline edits) must check against this — never against
// grantableDisciplines directly.
// ─────────────────────────────────────────────────────────────────────────────

export type PartnerDisciplineRange = {
  /** Slugs the partner may grant — always a subset of grantableDisciplines. */
  slugs: string[]
}

const GRANTABLE_SLUGS = new Set(grantableDisciplines.map((d) => d.slug))

/** Trusts the partnerId it is given — callers resolve it from the session. */
export async function getPartnerDisciplineRange(partnerId: string): Promise<PartnerDisciplineRange> {
  const { data, error } = await supabaseServer
    .from('partner_disciplines')
    .select('discipline')
    .eq('partner_id', partnerId)
    .is('revoked_at', null)
  if (error) throw error

  const assigned = (data ?? []).map((r) => r.discipline as string)
  // A discipline later made non-grantable drops out of the range here rather
  // than staying grantable through a stale row.
  return { slugs: assigned.filter((s) => GRANTABLE_SLUGS.has(s)) }
}

export function isInRange(range: PartnerDisciplineRange, slug: string): boolean {
  return range.slugs.includes(slug)
}

/** The grantable Discipline records inside a range, in catalogue order. */
export function disciplinesInRange(range: PartnerDisciplineRange): Discipline[] {
  return grantableDisciplines.filter((d) => range.slugs.includes(d.slug))
}
