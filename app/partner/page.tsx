import { redirect } from 'next/navigation'
import { requirePartner } from '@/lib/auth/permissions'
import { getPartnerCandidateProgress, type PartnerCandidateWithProgress } from '@/lib/partners/candidateProgress'
import { getPartnerCandidateAcceptanceStatus } from '@/lib/partners/candidateAcceptanceStatus'
import { supabaseServer } from '@/lib/supabase/server'
import { SecureAccountBanner } from '@/components/ui/SecureAccountBanner'
import { CandidatesTabs } from './_candidates-tabs'
import { getPartnerDisciplineRange, disciplinesInRange } from '@/lib/partners/disciplineRange'
import type { Discipline } from '@/types'

export const dynamic = 'force-dynamic'

export default async function PartnerCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>
}) {
  const { welcome } = await searchParams
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    redirect('/auth/login?next=/partner')
  }

  let candidates: PartnerCandidateWithProgress[] = []
  let loadError = false
  let hasActiveProgrammeTerms = false
  // null = couldn't load; [] = the admin has assigned none.
  let offeredDisciplines: Discipline[] | null = null
  try {
    // requirePartner guarantees a non-null partnerId.
    candidates = await getPartnerCandidateProgress(ctx.partnerId!)

    const acceptance = await getPartnerCandidateAcceptanceStatus(
      ctx.partnerId!,
      candidates.map((c) => c.candidateId)
    )
    const acceptanceByCandidate = new Map(acceptance.map((a) => [a.candidateId, a]))
    candidates = candidates.map((c) => {
      const a = acceptanceByCandidate.get(c.candidateId)
      return a
        ? { ...c, platformTermsAccepted: a.platformTermsAccepted, programmeTermsAccepted: a.programmeTermsAccepted }
        : c
    })

    const { data: activeDoc } = await supabaseServer
      .from('terms_documents')
      .select('id')
      .eq('document_type', 'partner_programme_terms')
      .eq('partner_id', ctx.partnerId!)
      .eq('is_active', true)
      .maybeSingle()
    hasActiveProgrammeTerms = !!activeDoc
  } catch {
    loadError = true
  }

  // Spec 20 — the invite form only offers the partner's admin-assigned range.
  try {
    offeredDisciplines = disciplinesInRange(await getPartnerDisciplineRange(ctx.partnerId!))
  } catch (err) {
    console.error('[partner] failed to load discipline range', err)
  }

  return (
    <div className="space-y-8">
      {welcome === '1' && <SecureAccountBanner />}
      <header>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-teal">Candidates</p>
        <h1 className="text-2xl font-bold text-navy">Your candidates</h1>
        <p className="mt-1 text-sm text-slate-600">
          View and manage the candidates you've provisioned, or add a new one.
        </p>
      </header>

      <CandidatesTabs candidates={candidates} loadError={loadError} hasActiveProgrammeTerms={hasActiveProgrammeTerms} offeredDisciplines={offeredDisciplines} />
    </div>
  )
}
