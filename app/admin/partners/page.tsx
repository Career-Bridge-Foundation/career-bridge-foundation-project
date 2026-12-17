import React from 'react'
import { supabaseServer } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/auth/permissions'
import { PartnersTabs } from './_partners-tabs'
import { loadAnalytics } from '@/lib/admin/directory'
import { StatTile } from '../_ui'

export const dynamic = 'force-dynamic'

/**
 * Platform terms (Spec 19) lives as a tab here — the one document type
 * super-admin still publishes. Partner programme terms and community
 * config both moved to the partner's own dashboard (app/partner/terms).
 */
export default async function PartnersPage() {
  // Super-admin only — partner-role grants access to an org's entire
  // candidate dataset, so bootstrapping a new org is a high-privilege op.
  await requireSuperAdmin()

  const { data: partners, error: partnersError } = await supabaseServer
    .from('partners')
    .select('id, name, slug, status, contact_email, subdomain, email_sender_name, email_sender_domain, created_at')
    .order('created_at', { ascending: false })

  const { data: termsDocs, error: termsError } = await supabaseServer
    .from('terms_documents')
    .select('id, document_type, partner_id, version, body, document_hash, published_at, is_active')
    .eq('document_type', 'platform_terms')
    .order('published_at', { ascending: false })

  // Spec 20 — each partner's active discipline range (empty = none assigned).
  const { data: rangeRows, error: rangeError } = await supabaseServer
    .from('partner_disciplines')
    .select('partner_id, discipline')
    .is('revoked_at', null)

  const rangeByPartner = new Map<string, string[]>()
  for (const r of rangeRows ?? []) {
    const list = rangeByPartner.get(r.partner_id as string) ?? []
    list.push(r.discipline as string)
    rangeByPartner.set(r.partner_id as string, list)
  }
  // Per-partner usage (staff, candidates, results, credits) for the rows and
  // the summary tiles. Non-fatal: the page still works without it.
  const analytics = await loadAnalytics().catch(() => null)
  const statsBy = new Map((analytics?.partners.stats ?? []).map(s => [s.id, s]))
  const partnersWithRange = (partners ?? []).map((p) => {
    const st = statsBy.get(p.id)
    return {
      ...p,
      disciplines: rangeByPartner.get(p.id) ?? [],
      stats: st ? { staff: st.staff, candidates: st.candidates, candidatesWithResults: st.candidatesWithResults, creditsIssued: st.creditsIssued, creditsUsed: st.creditsUsed } : null,
    }
  })
  const totals = {
    total: partnersWithRange.length,
    active: partnersWithRange.filter(p => p.status === 'approved').length,
    suspended: partnersWithRange.filter(p => p.status === 'suspended').length,
    candidates: analytics?.partners.stats.reduce((a, s) => a + s.candidates, 0) ?? 0,
    staff: analytics?.partners.stats.reduce((a, s) => a + s.staff, 0) ?? 0,
  }

  const error = partnersError ?? termsError ?? rangeError

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Partners</h1>
        <p className="text-sm mt-1 text-slate-600">
          Organisations and the Evidentize platform terms.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Partners" value={totals.total} sub={`${totals.active} active`} testId="partners-total" />
        <StatTile label="Suspended" value={totals.suspended} sub="Access revoked" accent="#e11d48" />
        <StatTile label="Partner staff" value={totals.staff} sub="Partner & mentor logins" accent="#003359" href="/admin/users?role=partner" />
        <StatTile label="Partner candidates" value={totals.candidates} sub="Across all partners" accent="#006FAD" />
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Couldn&apos;t load this page: <span className="font-mono">{error.message}</span>.
        </div>
      ) : (
        <PartnersTabs partners={partnersWithRange} termsDocs={termsDocs ?? []} />
      )}
    </div>
  )
}
