import Link from 'next/link'
import { redirect } from 'next/navigation'
import {
  ArrowRight,
  Bell,
  BookOpen,
  FolderOpen,
  LifeBuoy,
  Settings,
  UserRound,
} from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import { createClient } from '@/lib/supabase/server'
import { VERDICT_BANDS } from '@/lib/verdict-bands'
import { resultVerdictColor } from '@/lib/result-verdict-colors'
import {
  getTalentDashboard,
  type DashboardSimulation,
  type SimulationState,
  type TalentDashboard,
} from '@/lib/talent/dashboard'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Dashboard' }

/**
 * Talent Dashboard: where a talent lands after signing in on their partner's
 * subdomain (middleware.ts routes "/" here for candidates). Their activity at
 * a glance, the disciplines and simulations they can access, and shortcuts to
 * the pages they use most.
 *
 * Staff roles never get here: middleware keeps them in their own console.
 */
export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=/dashboard')

  let data: TalentDashboard | null = null
  try {
    data = await getTalentDashboard(user.id)
  } catch (err) {
    console.error('[dashboard] failed to load', err)
  }

  const firstName =
    (data?.fullName ?? (user.user_metadata?.full_name as string | undefined) ?? '').trim().split(' ')[0] || null

  return (
    <div className="flex min-h-screen flex-col bg-grey-bg">
      <Header variant="solid" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-24 pt-28">
        <header className="mb-8">
          <p className="mb-1 text-xs font-semibold uppercase tracking-brand-sm text-teal">Dashboard</p>
          <h1 className="text-2xl font-bold text-navy md:text-3xl">
            {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
          </h1>
          {data && <p className="mt-2 text-sm text-[#555]">{summaryLine(data)}</p>}
        </header>

        {!data ? (
          <p className="rounded-lg border border-border-light bg-white p-6 text-sm text-[#555]">
            We couldn&apos;t load your dashboard right now. Please refresh the page.
          </p>
        ) : (
          <div className="flex flex-col gap-8">
            {data.profileIncomplete && (
              <Link
                href="/account/profile?onboarding=1"
                className="flex items-center justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800 hover:bg-amber-100"
              >
                <span>Finish setting up your profile so your evidence carries your name.</span>
                <ArrowRight size={16} className="shrink-0" />
              </Link>
            )}

            <StatsRow data={data} />

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[2fr_1fr]">
              <div className="flex flex-col gap-8">
                {data.inProgress.length > 0 && (
                  <Panel title="Continue where you left off">
                    <ul className="divide-y divide-border-light">
                      {data.inProgress.map((s) => (
                        <SimulationRow key={s.slug} sim={s} />
                      ))}
                    </ul>
                  </Panel>
                )}

                <Panel
                  title="Your disciplines"
                  action={<Link href="/simulations" className="text-xs font-medium text-link-blue hover:opacity-80">View all</Link>}
                >
                  {data.disciplines.length === 0 ? (
                    <p className="text-sm text-[#555]">
                      No disciplines have been assigned to your programme yet. Contact your programme for access.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-6">
                      {data.disciplines.map((d) => (
                        <section key={d.slug}>
                          <div className="mb-2 flex items-center justify-between gap-4">
                            <h3 className="text-base font-bold text-navy">{d.name}</h3>
                            {d.status === 'available' && d.href && (
                              <Link href={d.href} className="text-xs font-medium text-teal hover:underline">
                                Open discipline →
                              </Link>
                            )}
                          </div>
                          {d.status !== 'available' ? (
                            <p className="text-sm text-[#999]">Coming soon</p>
                          ) : d.simulations.length === 0 ? (
                            <p className="text-sm text-[#999]">No simulations published yet.</p>
                          ) : (
                            <ul className="divide-y divide-border-light rounded-lg border border-border-light">
                              {d.simulations.map((s) => (
                                <SimulationRow key={s.slug} sim={s} padded />
                              ))}
                            </ul>
                          )}
                        </section>
                      ))}
                    </div>
                  )}
                </Panel>
              </div>

              <div className="flex flex-col gap-8">
                <Panel title="Verdict bands">
                  <BandBreakdown bands={data.bands} />
                </Panel>

                <Panel title="Recent results">
                  {data.recentResults.length === 0 ? (
                    <p className="text-sm text-[#555]">Your results will appear here once a submission is evaluated.</p>
                  ) : (
                    <ul className="divide-y divide-border-light">
                      {data.recentResults.map((r) => (
                        <li key={r.slug}>
                          <Link href={r.href} className="flex items-center justify-between gap-3 py-3 hover:opacity-80">
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium capitalize text-navy">{r.title}</span>
                              {r.evaluatedAt && (
                                <span className="text-xs text-[#999]">{formatDate(r.evaluatedAt)}</span>
                              )}
                            </span>
                            <BandChip band={r.band} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Shortcuts">
                  <ul className="grid grid-cols-1 gap-1">
                    <Shortcut href="/simulations" icon={<BookOpen size={16} />} label="Disciplines" />
                    <Shortcut
                      href="/portfolio"
                      icon={<FolderOpen size={16} />}
                      label="Portfolio"
                      hint={data.portfolio ? (data.portfolio.isPublic ? 'Public' : 'Private') : 'Not created yet'}
                    />
                    <Shortcut
                      href="/notifications"
                      icon={<Bell size={16} />}
                      label="Notifications"
                      hint={data.unreadNotifications > 0 ? `${data.unreadNotifications} unread` : undefined}
                    />
                    <Shortcut href="/account/profile" icon={<UserRound size={16} />} label="My profile" />
                    <Shortcut href="/account/settings" icon={<Settings size={16} />} label="Account settings" />
                    <Shortcut href="/account/support" icon={<LifeBuoy size={16} />} label="Help & support" />
                  </ul>
                </Panel>
              </div>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  )
}

function summaryLine(d: TalentDashboard): string {
  const { available, submitted, inProgress } = d.stats
  if (available === 0) return 'Simulations will appear here once your programme assigns them.'
  if (submitted === 0 && inProgress === 0) {
    return `You have ${available} simulation${available === 1 ? '' : 's'} to choose from. Pick one to start building your evidence.`
  }
  const parts = [`You've submitted ${submitted} of ${available} simulation${available === 1 ? '' : 's'}`]
  if (inProgress > 0) parts.push(`${inProgress} in progress`)
  return `${parts.join(', ')}.`
}

function StatsRow({ data }: { data: TalentDashboard }) {
  const items = [
    { label: 'Available', value: data.stats.available },
    { label: 'In progress', value: data.stats.inProgress },
    { label: 'Submitted', value: data.stats.submitted },
    { label: 'Results', value: data.stats.evaluated },
  ]
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border-light bg-border-light md:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="bg-white px-5 py-4">
          <p className="text-[11px] font-medium uppercase tracking-brand-xs text-[#999]">{i.label}</p>
          <p className="mt-1 text-2xl font-bold text-navy">{i.value}</p>
        </div>
      ))}
    </div>
  )
}

function Panel({
  title,
  action,
  children,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="rounded-lg border border-border-light bg-white p-6">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-sm font-bold uppercase tracking-brand-xs text-navy">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function SimulationRow({ sim, padded = false }: { sim: DashboardSimulation; padded?: boolean }) {
  return (
    <li>
      <Link
        href={sim.href}
        className={`flex items-center justify-between gap-3 py-3 hover:bg-grey-bg/60 ${padded ? 'px-4' : ''}`}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-navy">{sim.title}</span>
          {sim.isPractice && <span className="text-xs text-[#999]">Practice trial</span>}
        </span>
        <StateChip state={sim.state} />
      </Link>
    </li>
  )
}

function StateChip({ state }: { state: SimulationState }) {
  switch (state.kind) {
    case 'evaluated':
      return <BandChip band={state.band} />
    case 'awaiting_result':
      return <Chip className="border-blue-200 bg-blue-50 text-blue-700">Awaiting result</Chip>
    case 'in_progress':
      return <Chip className="border-amber-200 bg-amber-50 text-amber-700">In progress</Chip>
    default:
      return <Chip className="border-slate-200 bg-slate-50 text-slate-500">Not started</Chip>
  }
}

function BandChip({ band }: { band: string }) {
  const color = resultVerdictColor(band)
  return (
    <span
      className="shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
      style={{ color, borderColor: `${color}55`, backgroundColor: `${color}12` }}
    >
      {band}
    </span>
  )
}

function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${className}`}>
      {children}
    </span>
  )
}

function BandBreakdown({ bands }: { bands: Record<string, number> }) {
  const total = Object.values(bands).reduce((a, b) => a + b, 0)
  if (total === 0) {
    return <p className="text-sm text-[#555]">No results yet. Your verdict bands will build up here.</p>
  }
  return (
    <ul className="flex flex-col gap-3">
      {VERDICT_BANDS.map((band) => {
        const count = bands[band] ?? 0
        const pct = Math.round((count / total) * 100)
        return (
          <li key={band}>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium text-navy">{band}</span>
              <span className="text-[#999]">{count}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: resultVerdictColor(band) }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function Shortcut({
  href,
  icon,
  label,
  hint,
}: {
  href: string
  icon: React.ReactNode
  label: string
  hint?: string
}) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between gap-3 rounded-md px-2 py-2.5 hover:bg-grey-bg">
        <span className="flex items-center gap-3 text-sm font-medium text-navy">
          <span className="text-teal">{icon}</span>
          {label}
        </span>
        {hint && <span className="text-xs text-[#999]">{hint}</span>}
      </Link>
    </li>
  )
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
