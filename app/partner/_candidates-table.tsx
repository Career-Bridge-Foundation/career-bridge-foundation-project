'use client'

import { useState } from 'react'
import Link from 'next/link'
import { disciplines } from '@/lib/disciplines-data'
import { highestVerdictBand } from '@/lib/portfolio/highestVerdictBand'
import type { PartnerCandidateWithProgress } from '@/lib/partners/candidateProgress'
import { partnerVerdictStyle } from '@/lib/verdict-bands'
import { COUNTRIES } from '@/lib/countries'
import { getPricingRegion } from '@/lib/entitlement/pricingRegion'
import { PRICING_REGION_LABEL } from '@/lib/entitlement/foundingCohortPricing'
import { CandidateDisciplinesEditor } from './_candidate-disciplines-editor'

const DISCIPLINE_NAME = new Map(disciplines.map((d) => [d.slug, d.name] as const))

function CountryCell({ candidate }: { candidate: PartnerCandidateWithProgress }) {
  const [country, setCountry] = useState(candidate.country)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const locked = !!candidate.countryLockedAt

  if (locked) {
    const name = COUNTRIES.find((c) => c.code === country)?.name ?? country ?? '—'
    return (
      <div className="text-xs text-slate-500" title="Locked after first purchase — super-admin only">
        {name} <span className="text-slate-400">🔒</span>
      </div>
    )
  }

  async function handleChange(next: string) {
    const prev = country
    setCountry(next)
    setSaving(true)
    setErr(null)
    try {
      const res = await fetch(`/api/partner/candidates/${candidate.candidateId}/country`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ country: next }),
      })
      if (!res.ok) {
        setCountry(prev)
        const data = await res.json().catch(() => ({}))
        setErr(data?.error ?? 'Could not update country')
      }
    } catch {
      setCountry(prev)
      setErr('Network error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <select
        value={country ?? ''}
        onChange={(e) => handleChange(e.target.value)}
        disabled={saving}
        className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-700 disabled:opacity-50"
      >
        <option value="">Not set</option>
        {COUNTRIES.map((c) => (
          <option key={c.code} value={c.code}>{c.name}</option>
        ))}
      </select>
      {err && <p className="mt-0.5 text-[11px] text-red-600">{err}</p>}
    </div>
  )
}

function TierCell({ country }: { country: string | null }) {
  if (!country) return <span className="text-xs text-slate-400">—</span>
  const region = getPricingRegion(country)
  return <span className="text-xs text-slate-600">{PRICING_REGION_LABEL[region]}</span>
}

// A portfolio is the candidate's own permanent, verified artefact — it must
// never be tied to a partner's subdomain. If a partner later leaves and
// their subdomain is unassigned, a link a partner copied from their own
// console must still resolve. This mirrors app/portfolio/[slug]/ShareButton
// .tsx's own pattern, not a fresh decision.
const PORTFOLIO_BASE_URL = process.env.NEXT_PUBLIC_BASE_URL ?? 'https://app.evidentize.io'

export type CandidateStatus = 'Not started' | 'In progress' | 'Evaluated'
export type CandidateMeta = { started: number; evaluated: number; best: string | null; status: CandidateStatus }
export type SortKey = 'name' | 'progress' | 'verdict' | 'status'
export type SortState = { key: SortKey; dir: 'asc' | 'desc' }

/** Shared per-candidate derivation — used by the table (render) and the panel (filter/sort). */
export function candidateMeta(c: PartnerCandidateWithProgress): CandidateMeta {
  const started = c.simulations.length
  const evaluated = c.simulations.filter((s) => s.verdictBand).length
  const best = highestVerdictBand(c.simulations.map((s) => s.verdictBand).filter((b): b is string => !!b))
  const status: CandidateStatus = started === 0 ? 'Not started' : evaluated === 0 ? 'In progress' : 'Evaluated'
  return { started, evaluated, best, status }
}

const STATUS_STYLE: Record<CandidateStatus, string> = {
  'Not started': 'bg-slate-100 text-slate-500 border-slate-200',
  'In progress': 'bg-amber-50 text-amber-700 border-amber-200',
  Evaluated: 'bg-teal/10 text-teal border-teal/30',
}

function Th({ label, sortKey, sort, onSort }: { label: string; sortKey?: SortKey; sort?: SortState; onSort?: (k: SortKey) => void }) {
  if (!sortKey || !onSort) return <th className="px-4 py-3 font-medium">{label}</th>
  const active = sort?.key === sortKey
  return (
    <th className="px-4 py-3 font-medium">
      <button onClick={() => onSort(sortKey)} className="inline-flex items-center gap-1 hover:text-slate-700">
        {label}
        <span className="text-[9px] text-slate-400">{active ? (sort!.dir === 'asc' ? '▲' : '▼') : ''}</span>
      </button>
    </th>
  )
}

export function CandidatesTable({
  candidates,
  sort,
  onSort,
  linkDetail = true,
  showAdminColumns = false,
  disciplineApiBase,
}: {
  candidates: PartnerCandidateWithProgress[]
  sort?: SortState
  onSort?: (k: SortKey) => void
  linkDetail?: boolean // false (mentor) → name is plain text, no link to the raw-submission detail
  showAdminColumns?: boolean // Terms column — partner-only administrative concern, not shown to mentors
  disciplineApiBase?: '/api/partner' | '/api/mentor' // set → per-row "Edit" disciplines action (Spec 20)
}) {
  const [editing, setEditing] = useState<PartnerCandidateWithProgress | null>(null)

  const editButton = (c: PartnerCandidateWithProgress) =>
    disciplineApiBase && (
      <button
        type="button"
        onClick={() => setEditing(c)}
        className="mt-1 text-xs font-medium text-teal hover:underline"
      >
        Edit
      </button>
    )

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      {editing && disciplineApiBase && (
        <CandidateDisciplinesEditor
          candidateId={editing.candidateId}
          candidateName={editing.fullName ?? editing.email ?? 'Unnamed candidate'}
          apiBase={disciplineApiBase}
          onClose={() => setEditing(null)}
        />
      )}
      {/* Phones: one card per candidate. Eight columns can't fit. */}
      <ul className="divide-y divide-slate-100 md:hidden">
        {candidates.map((c) => {
          const { started, evaluated, best, status } = candidateMeta(c)
          const termsAccepted = c.platformTermsAccepted && c.programmeTermsAccepted
          return (
            <li key={c.candidateId} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {linkDetail ? (
                    <Link href={`/partner/candidates/${c.candidateId}`} className="font-medium text-navy hover:underline">
                      {c.fullName ?? 'Unnamed candidate'}
                    </Link>
                  ) : (
                    <p className="font-medium text-slate-900">{c.fullName ?? 'Unnamed candidate'}</p>
                  )}
                  <p className="break-words text-xs text-slate-500">{c.email ?? '—'}</p>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>
                  {status}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">Disciplines</dt>
                  <dd className="text-slate-700">
                    {c.disciplines.map((slug) => DISCIPLINE_NAME.get(slug) ?? slug).join(', ') || '—'}
                    <div>{editButton(c)}</div>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Progress</dt>
                  <dd className="text-slate-700">{started === 0 ? '—' : `${evaluated}/${started} evaluated`}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Latest verdict</dt>
                  <dd className="text-slate-700">{best ?? '—'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-slate-500">Country</dt>
                  <dd className="[&_select]:max-w-full"><CountryCell candidate={c} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Tier</dt>
                  <dd><TierCell country={c.country} /></dd>
                </div>
                {showAdminColumns && (
                  <div>
                    <dt className="text-xs text-slate-500">Terms</dt>
                    <dd className={termsAccepted ? 'text-slate-700' : 'text-amber-700'}>{termsAccepted ? 'Accepted' : 'Pending'}</dd>
                  </div>
                )}
              </dl>
              <Link
                href={`${PORTFOLIO_BASE_URL}/portfolio/${c.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-block text-xs font-medium text-teal hover:underline"
              >
                Public portfolio ↗
              </Link>
            </li>
          )
        })}
      </ul>
      <div className="hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <Th label="Candidate" sortKey="name" sort={sort} onSort={onSort} />
            <th className="px-4 py-3 font-medium">Disciplines</th>
            <th className="px-4 py-3 font-medium">Country</th>
            <th className="px-4 py-3 font-medium">Tier</th>
            <Th label="Progress" sortKey="progress" sort={sort} onSort={onSort} />
            <Th label="Latest verdict" sortKey="verdict" sort={sort} onSort={onSort} />
            <Th label="Status" sortKey="status" sort={sort} onSort={onSort} />
            {showAdminColumns && <th className="px-4 py-3 font-medium">Terms</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {candidates.map((c) => {
            const { started, evaluated, best, status } = candidateMeta(c)
            const termsAccepted = c.platformTermsAccepted && c.programmeTermsAccepted
            return (
              <tr key={c.candidateId} className="hover:bg-slate-50">
                <td className="px-4 py-3 align-top">
                  {linkDetail ? (
                    <Link href={`/partner/candidates/${c.candidateId}`} className="font-medium text-navy hover:underline">
                      {c.fullName ?? 'Unnamed candidate'}
                    </Link>
                  ) : (
                    <div className="font-medium text-slate-900">{c.fullName ?? 'Unnamed candidate'}</div>
                  )}
                  <div className="text-xs text-slate-500">{c.email ?? '—'}</div>
                  <Link href={`${PORTFOLIO_BASE_URL}/portfolio/${c.slug}`} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-teal hover:underline">
                    Public portfolio ↗
                  </Link>
                </td>
                <td className="px-4 py-3 align-top">
                  <div className="flex flex-wrap gap-1">
                    {c.disciplines.map((slug) => (
                      <span key={slug} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600">
                        {DISCIPLINE_NAME.get(slug) ?? slug}
                      </span>
                    ))}
                  </div>
                  {editButton(c)}
                </td>
                <td className="px-4 py-3 align-top">
                  <CountryCell candidate={c} />
                </td>
                <td className="px-4 py-3 align-top">
                  <TierCell country={c.country} />
                </td>
                <td className="px-4 py-3 align-top text-slate-600">
                  {started === 0 ? <span className="text-slate-400">—</span> : <span>{evaluated}/{started} evaluated</span>}
                </td>
                <td className="px-4 py-3 align-top">
                  {best ? (
                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${partnerVerdictStyle(best)}`}>
                      {best}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3 align-top">
                  <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>
                    {status}
                  </span>
                </td>
                {showAdminColumns && (
                  <td className="px-4 py-3 align-top">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        termsAccepted ? 'bg-teal/10 text-teal border-teal/30' : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {termsAccepted ? 'Accepted' : 'Pending'}
                    </span>
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
    </div>
  )
}
