import React from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { format } from 'date-fns'
import { getCurrentUserRole } from '@/lib/auth/permissions'
import { loadAnalytics } from '@/lib/admin/directory'
import { BarList, DailyColumns, PageHeader, Section, StatTile, ROLE_LABEL, money, pct, INK_MUTED } from '../_ui'

export const dynamic = 'force-dynamic'

const VERDICT_ORDER = ['Distinction', 'Merit', 'Pass', 'Borderline', 'Did Not Pass']
const PARTNER_STATUS: Record<string, string> = {
  approved: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  pending: 'bg-amber-50 border-amber-200 text-amber-700',
  suspended: 'bg-red-50 border-red-200 text-red-700',
}

export default async function AnalyticsPage() {
  const ctx = await getCurrentUserRole()
  if (!ctx || !['admin', 'super_admin'].includes(ctx.role) || (ctx.role === 'admin' && !ctx.permissions.canViewAnalytics)) {
    redirect('/admin')
  }

  const a = await loadAnalytics()
  const { users, funnel, activity, partners, revenue } = a
  const isSuper = ctx.role === 'super_admin'

  const funnelRows = [
    { label: 'Signed up as candidate', value: funnel.candidates, href: '/admin/users?role=candidate' },
    { label: 'Has a portfolio', value: funnel.withPortfolio },
    { label: 'Started a simulation', value: funnel.started, href: '/admin/users?role=candidate&sim=started_no_results' },
    { label: 'Has a result', value: funnel.withResults, href: '/admin/users?role=candidate&sim=results' },
    { label: 'Earned a credential', value: funnel.withCredentials },
  ]

  return (
    <div className="space-y-5">
      <PageHeader
        title="Analytics"
        subtitle={`Everything happening across the platform · updated ${format(new Date(a.generatedAt), 'd MMM yyyy, HH:mm')}`}
      />

      {/* ── Headline numbers ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatTile label="Total users" value={users.total} sub={`+${users.new30} in 30 days`} href="/admin/users" testId="analytics-users-total" />
        <StatTile label="Candidates" value={funnel.candidates} sub={`${funnel.withResults} with results`} href="/admin/users?role=candidate" accent="#006FAD" />
        <StatTile label="Partners" value={partners.total} sub={`${partners.byStatus.suspended ?? 0} suspended`} href={isSuper ? '/admin/partners' : undefined} accent="#003359" />
        <StatTile label="Simulations taken" value={activity.sessions} sub={`${activity.completionRate ?? 0}% evaluated`} accent="#4DC5D2" />
        <StatTile label="Pass rate" value={activity.passRate === null ? '—' : `${activity.passRate}%`} sub={`Avg score ${activity.avgScore ?? '—'}`} accent="#16a34a" />
        <StatTile label="Credentials issued" value={activity.credentials} sub={`${funnel.withCredentials} candidates`} accent="#d97706" />
      </div>

      {/* ── Candidate funnel + results gap ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Section title="Candidate journey" action={{ href: '/admin/users?role=candidate', label: 'See candidates' }}>
          <div className="p-5">
            <BarList rows={funnelRows} total={funnel.candidates} color="#006FAD" />
          </div>
        </Section>
        <Section title="Who has (and hasn't got) simulation results">
          <div className="p-5 grid gap-3 sm:grid-cols-3 text-center">
            {[
              { label: 'Have results', value: funnel.withResults, href: '/admin/users?role=candidate&sim=results', cls: 'bg-emerald-50 text-emerald-700' },
              { label: 'Started, no result', value: funnel.startedNoResults, href: '/admin/users?role=candidate&sim=started_no_results', cls: 'bg-amber-50 text-amber-700' },
              { label: 'Never started', value: funnel.neverStarted, href: '/admin/users?role=candidate&sim=never_started', cls: 'bg-slate-100 text-slate-700' },
            ].map(c => (
              <Link key={c.label} href={c.href} className={`rounded-xl p-4 hover:opacity-85 ${c.cls}`}>
                <div className="text-2xl font-bold tabular-nums">{c.value}</div>
                <div className="text-[11px] font-semibold uppercase tracking-wide mt-1">{c.label}</div>
                <div className="text-xs mt-1 opacity-75">{pct(c.value, funnel.candidates)}% of candidates</div>
              </Link>
            ))}
          </div>
          <p className="px-5 pb-5 text-xs" style={{ color: INK_MUTED }}>
            Click a box to see the exact people. &ldquo;Started, no result&rdquo; is anyone with an in-progress or submitted-but-unevaluated session.
          </p>
        </Section>
      </div>

      {/* ── Trends ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Section title="New sign-ups"><div className="p-5"><DailyColumns data={users.signups30} label="Sign-ups" color="#003359" /></div></Section>
        <Section title="Simulations started"><div className="p-5"><DailyColumns data={activity.sessions30} label="Simulations started" color="#006FAD" /></div></Section>
        <Section title="Results produced"><div className="p-5"><DailyColumns data={activity.results30} label="Results" color="#0e8a96" /></div></Section>
      </div>

      {/* ── Users ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Section title="Users by role" action={{ href: '/admin/users', label: 'Manage users' }}>
          <div className="p-5">
            <BarList
              rows={Object.entries(users.byRole).sort((x, y) => y[1] - x[1]).map(([r, v]) => ({ label: ROLE_LABEL[r] ?? r, value: v, href: `/admin/users?role=${r}` }))}
              total={users.total}
              color="#003359"
            />
          </div>
        </Section>
        <Section title="Engagement & account health">
          <dl className="grid grid-cols-2 gap-px bg-slate-100">
            {[
              ['Signed in (7 days)', users.active7],
              ['Signed in (30 days)', users.active30],
              ['New (7 days)', users.new7],
              ['New (30 days)', users.new30],
              ['Never signed in', users.neverSignedIn],
              ['Email unconfirmed', users.unconfirmed],
              ['Suspended', users.suspended],
              ['Waitlist sign-ups', a.waitlist],
            ].map(([label, value]) => (
              <div key={label as string} className="bg-white px-5 py-3">
                <dt className="text-xs" style={{ color: INK_MUTED }}>{label}</dt>
                <dd className="text-lg font-bold text-navy tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>

      {/* ── Results quality ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-4">
        <Section title="Verdict bands">
          <div className="p-5">
            <BarList
              rows={VERDICT_ORDER.map(v => ({ label: v, value: activity.verdicts[v] ?? 0 }))}
              total={activity.results}
              color="#0e8a96"
              emptyText="No results yet"
            />
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs flex justify-between" style={{ color: INK_MUTED }}>
              <span>{activity.practiceRuns} practice runs</span>
              <span>{activity.sessionsByStatus.in_progress ?? 0} in progress · {activity.sessionsByStatus.submitted ?? 0} awaiting evaluation</span>
            </div>
          </div>
        </Section>
        <Section title="Simulation performance" action={{ href: '/admin/simulations', label: 'All simulations' }}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-[#f8fafd]">
                  <th className="px-5 py-2">Simulation</th>
                  <th className="px-5 py-2 text-right">Attempts</th>
                  <th className="px-5 py-2 text-right">Results</th>
                  <th className="px-5 py-2 text-right">Pass rate</th>
                  <th className="px-5 py-2 text-right">Avg score</th>
                </tr>
              </thead>
              <tbody>
                {activity.topSimulations.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-8 text-center text-slate-500">No attempts yet</td></tr>
                )}
                {activity.topSimulations.slice(0, 12).map(s => (
                  <tr key={s.slug} className="border-t border-slate-100">
                    <td className="px-5 py-2.5"><Link href={`/admin/simulations/${s.slug}`} className="text-navy hover:underline">{s.title}</Link></td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.attempts}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.results}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.passRate === null ? '—' : `${s.passRate}%`}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{s.avgScore ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-xs border-t border-slate-100" style={{ color: INK_MUTED }}>
            Library: {activity.simulations} simulations — {Object.entries(activity.simsByStatus).map(([k, v]) => `${v} ${k.replace('_', ' ')}`).join(' · ')}
          </p>
        </Section>
      </div>

      {/* ── Partners ── */}
      <Section title={`Partners (${partners.total})`} action={isSuper ? { href: '/admin/partners', label: 'Manage partners' } : undefined}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-[#f8fafd]">
                <th className="px-5 py-2">Partner</th>
                <th className="px-5 py-2">Status</th>
                <th className="px-5 py-2 text-right">Staff</th>
                <th className="px-5 py-2 text-right">Candidates</th>
                <th className="px-5 py-2 text-right">With results</th>
                <th className="px-5 py-2 text-right">Credits issued</th>
                <th className="px-5 py-2 text-right">Credits used</th>
              </tr>
            </thead>
            <tbody>
              {partners.stats.length === 0 && (
                <tr><td colSpan={7} className="px-5 py-8 text-center text-slate-500">No partners yet</td></tr>
              )}
              {partners.stats.map(p => (
                <tr key={p.id} className="border-t border-slate-100" data-testid="analytics-partner-row">
                  <td className="px-5 py-2.5">
                    <Link href={`/admin/users?partner=${p.id}`} className="text-navy hover:underline">{p.name}</Link>
                    {p.subdomain && <div className="text-xs text-slate-500">{p.subdomain}</div>}
                  </td>
                  <td className="px-5 py-2.5">
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${PARTNER_STATUS[p.status] ?? 'bg-slate-50 border-slate-200 text-slate-600'}`}>{p.status}</span>
                  </td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{p.staff}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{p.candidates}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{p.candidatesWithResults}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{p.creditsIssued}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{p.creditsUsed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* ── Revenue ── */}
      <Section title="Revenue">
        <div className="p-5">
          {Object.keys(revenue.byCurrency).length === 0 ? (
            <p className="text-sm text-center py-4" style={{ color: INK_MUTED }}>No payments yet</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {Object.entries(revenue.byCurrency).map(([cur, r]) => (
                <div key={cur} className="rounded-xl bg-slate-50 p-4">
                  <div className="text-xs font-semibold text-slate-500">{cur} · {r.count} payment{r.count === 1 ? '' : 's'}</div>
                  <div className="text-2xl font-bold text-navy tabular-nums mt-1">{money(r.gross, cur)}</div>
                  <div className="text-xs mt-1" style={{ color: INK_MUTED }}>{money(r.net, cur)} net after fees</div>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs mt-3" style={{ color: INK_MUTED }}>
            {revenue.packTransactions} credit-pack purchases · {revenue.directPurchases} direct purchases
          </p>
        </div>
      </Section>
    </div>
  )
}
