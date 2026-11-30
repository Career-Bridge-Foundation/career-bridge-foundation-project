import React from 'react'
import Link from 'next/link'
import type { Analytics } from '@/lib/admin/directory'
import { BarList, DailyColumns, Section, StatTile, ROLE_LABEL, pct } from './_ui'

/** Dashboard "at a glance" block — the platform-wide summary for admins. */
export function PlatformSummary({ a, isSuperAdmin }: { a: Analytics; isSuperAdmin: boolean }) {
  const { users, funnel, activity, partners } = a
  const recentSignups = a.directory.slice(0, 5)

  return (
    <div className="space-y-4" data-testid="platform-summary">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: 'rgba(0,51,89,0.55)', letterSpacing: '0.1em' }}>
          Platform at a glance
        </h2>
        <Link href="/admin/analytics" className="text-xs font-semibold hover:opacity-70" style={{ color: '#006FAD' }}>
          Full analytics →
        </Link>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatTile label="Total users" value={users.total} sub={`+${users.new7} this week`} href="/admin/users" testId="dash-users-total" />
        <StatTile label="Candidates" value={funnel.candidates} sub={`${users.active7} users active this week`} href="/admin/users?role=candidate" accent="#006FAD" />
        <StatTile
          label="Partners"
          value={partners.total}
          sub={`${partners.byStatus.approved ?? 0} active · ${partners.byStatus.suspended ?? 0} suspended`}
          href={isSuperAdmin ? '/admin/partners' : '/admin/analytics'}
          accent="#003359"
          testId="dash-partners-total"
        />
        <StatTile label="Have results" value={funnel.withResults} sub={`${pct(funnel.withResults, funnel.candidates)}% of candidates`} href="/admin/users?role=candidate&sim=results" accent="#16a34a" />
        <StatTile label="No results yet" value={funnel.candidates - funnel.withResults} sub={`${funnel.startedNoResults} started · ${funnel.neverStarted} never started`} href="/admin/users?role=candidate&sim=never_started" accent="#d97706" />
        <StatTile label="Credentials" value={activity.credentials} sub={`Pass rate ${activity.passRate ?? '—'}%`} accent="#4DC5D2" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Section title="Sign-ups (30 days)" action={{ href: '/admin/analytics', label: 'Trends' }}>
          <div className="p-5"><DailyColumns data={users.signups30} label="Sign-ups" color="#003359" /></div>
        </Section>
        <Section title="Users by role" action={{ href: '/admin/users', label: 'Manage' }}>
          <div className="p-5">
            <BarList
              rows={Object.entries(users.byRole).sort((x, y) => y[1] - x[1]).map(([r, v]) => ({ label: ROLE_LABEL[r] ?? r, value: v, href: `/admin/users?role=${r}` }))}
              total={users.total}
              color="#003359"
            />
          </div>
        </Section>
        <Section title="Newest users" action={{ href: '/admin/users', label: 'All users' }}>
          <ul className="divide-y divide-slate-100">
            {recentSignups.map(u => (
              <li key={u.id}>
                <Link href={`/admin/users/${u.id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-[#f8fafd]">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-navy truncate">{u.fullName || u.email}</span>
                    <span className="block text-xs text-slate-500 truncate">{ROLE_LABEL[u.role] ?? u.role}{u.partnerName ? ` · ${u.partnerName}` : ''}</span>
                  </span>
                  <span className="text-xs text-slate-500 shrink-0 tabular-nums">{u.results} result{u.results === 1 ? '' : 's'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  )
}
