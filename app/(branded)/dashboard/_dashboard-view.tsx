import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { SimulationCard } from '@/components/simulation/SimulationCard'
import { VERDICT_BANDS } from '@/lib/verdict-bands'
import { resultVerdictColor } from '@/lib/result-verdict-colors'
import type { OpenSimulation, TalentDashboard } from '@/lib/talent/dashboard'

/** Unfinished simulations listed under the main one before the rest fold away. */
const VISIBLE_OPEN = 2

export function DashboardView({ data, firstName }: { data: TalentDashboard | null; firstName: string | null }) {
  const isNew = !!data && data.completedCount === 0 && data.awaitingCount === 0 && data.open.length === 0

  return (
    <>
      <header className="mb-8">
        <h1 className="text-2xl font-bold leading-heading text-navy md:text-3xl">
          {isNew ? 'Welcome' : 'Welcome back'}{firstName ? `, ${firstName}` : ''}
        </h1>
        {data && <p className="mt-2 text-sm text-[#555]">{summaryLine(data, isNew)}</p>}
      </header>

      {!data ? (
        <p className="rounded-lg border border-border-light bg-white p-6 text-sm text-[#555]">
          We couldn&apos;t load your dashboard right now. Please refresh the page.
        </p>
      ) : (
        <div className="flex flex-col gap-10">
          {data.profileIncomplete && (
            <Link
              href="/account/profile?onboarding=1"
              className="flex items-center justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800 hover:bg-amber-100"
            >
              <span>Add your name to your profile. You need it before you can start a simulation.</span>
              <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
            </Link>
          )}

          {data.open.length > 0 && <ContinueSection open={data.open} />}

          {data.suggestions && (
            <section>
              <SectionHeading
                title={isNew ? 'Choose your first simulation' : `Next in ${data.suggestions.discipline.name}`}
                href={data.suggestions.discipline.href}
                linkLabel={`Browse ${data.suggestions.discipline.name}`}
              />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {/* SimulationCard owns the credit, access and retake checks, so
                    starting from here behaves exactly like the discipline page. */}
                {data.suggestions.simulations.map((s) => (
                  <div key={s.slug} className="grid overflow-hidden rounded-lg border border-border-light">
                    <SimulationCard simulation={s} hasAccess />
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className={isNew ? '' : 'grid grid-cols-1 gap-10 lg:grid-cols-[3fr_2fr]'}>
            <DisciplinesSection data={data} />
            {!isNew && <ResultsSection data={data} />}
          </div>
        </div>
      )}
    </>
  )
}

function summaryLine(d: TalentDashboard, isNew: boolean): string {
  if (isNew) {
    return d.suggestions
      ? 'Complete a simulation to earn your first piece of verified evidence.'
      : 'Simulations will appear here once your programme gives you access.'
  }
  const parts: string[] = []
  if (d.completedCount > 0) parts.push(`${d.completedCount} completed`)
  if (d.openCount > 0) parts.push(`${d.openCount} to finish`)
  if (d.awaitingCount > 0) parts.push(`${d.awaitingCount} awaiting a result`)
  return `Your simulations: ${parts.join(', ')}.`
}

function SectionHeading({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className="text-lg font-bold text-navy">{title}</h2>
      {href && (
        <Link href={href} className="text-sm font-medium text-teal hover:underline">
          {linkLabel}
        </Link>
      )}
    </div>
  )
}

function openDetail(s: OpenSimulation): string {
  const date = formatDate(s.since)
  const status = s.kind === 'in_progress' ? 'Started' : 'Unlocked'
  return [s.company, s.disciplineName, date && `${status} ${date}`].filter(Boolean).join(' · ')
}

function ContinueSection({ open }: { open: OpenSimulation[] }) {
  const [first, ...rest] = open
  const visible = rest.slice(0, VISIBLE_OPEN)
  const folded = rest.slice(VISIBLE_OPEN)
  return (
    <section>
      <div className="flex flex-col gap-6 rounded-lg bg-navy p-6 md:flex-row md:items-center md:justify-between md:p-8">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-white/80">
            {first.kind === 'in_progress' ? 'Pick up where you left off' : 'Unlocked and ready to start'}
          </h2>
          <p className="mt-2 text-xl font-bold leading-heading text-white md:text-2xl">{first.title}</p>
          <p className="mt-2 text-sm text-white/80">{openDetail(first)}</p>
        </div>
        <Link
          href={first.href}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-white px-6 py-3 text-sm font-semibold text-navy hover:bg-white/90"
        >
          {first.kind === 'in_progress' ? 'Continue' : 'Start'}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>

      {visible.length > 0 && (
        <div className="mt-3 rounded-lg border border-border-light bg-white">
          <ul className="divide-y divide-border-light">
            {visible.map((s) => <OpenRow key={s.slug} sim={s} />)}
          </ul>
          {folded.length > 0 && (
            <details className="border-t border-border-light">
              <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-teal hover:underline">
                Show {folded.length} more to finish
              </summary>
              <ul className="divide-y divide-border-light border-t border-border-light">
                {folded.map((s) => <OpenRow key={s.slug} sim={s} />)}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  )
}

function OpenRow({ sim }: { sim: OpenSimulation }) {
  return (
    <li>
      <Link href={sim.href} className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-grey-bg">
        <span className="min-w-0">
          <span className="block text-sm font-medium text-navy">{sim.title}</span>
          <span className="block text-xs text-[#666]">{openDetail(sim)}</span>
        </span>
        <span className="shrink-0 text-sm font-medium text-teal">
          {sim.kind === 'in_progress' ? 'Continue' : 'Start'}
        </span>
      </Link>
    </li>
  )
}

function DisciplinesSection({ data }: { data: TalentDashboard }) {
  return (
    <section>
      <SectionHeading
        title="Your disciplines"
        href={data.totalDisciplines > 0 ? '/simulations' : undefined}
        linkLabel="View all disciplines"
      />
      {data.disciplines.length === 0 ? (
        <p className="rounded-lg border border-border-light bg-white p-5 text-sm text-[#555]">
          {data.totalDisciplines > 0
            ? 'Your disciplines are coming soon. Simulations will appear here when they open.'
            : 'No disciplines have been assigned to your programme yet. Contact your programme for access.'}
        </p>
      ) : (
        <ul className="divide-y divide-border-light overflow-hidden rounded-lg border border-border-light bg-white">
          {data.disciplines.map((d) => (
            <li key={d.slug}>
              <Link href={d.href} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-grey-bg">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-navy">{d.name}</span>
                  <span className="block text-xs text-[#666]">
                    {[
                      d.completed > 0 && `${d.completed} completed`,
                      d.available !== null && `${formatCount(d.available)} available`,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <ArrowRight size={16} className="shrink-0 text-teal" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ResultsSection({ data }: { data: TalentDashboard }) {
  const bands = VERDICT_BANDS.filter((b) => data.bands[b])
  const empty = data.recentResults.length === 0 && data.awaiting.length === 0
  return (
    <section>
      <SectionHeading title="Latest results" href="/portfolio" linkLabel="View portfolio" />
      <div className="rounded-lg border border-border-light bg-white">
        {empty ? (
          <p className="p-5 text-sm text-[#555]">Your results will appear here after you submit a simulation.</p>
        ) : (
          <ul className="divide-y divide-border-light">
            {data.awaiting.map((a) => (
              <li key={a.key} className="flex items-center justify-between gap-4 px-5 py-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-navy">{a.title}</span>
                  {a.submittedAt && <span className="block text-xs text-[#666]">Submitted {formatDate(a.submittedAt)}</span>}
                </span>
                <span className="shrink-0 text-xs font-medium text-[#555]">Awaiting result</span>
              </li>
            ))}
            {data.recentResults.map((r) => (
              <li key={r.key}>
                <Link href={r.href} className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-grey-bg">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-navy">{r.title}</span>
                    {r.evaluatedAt && <span className="block text-xs text-[#666]">{formatDate(r.evaluatedAt)}</span>}
                  </span>
                  <Band band={r.band} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {data.completedCount > data.recentResults.length && bands.length > 0 && (
          <div className="border-t border-border-light px-5 py-4">
            <p className="text-xs text-[#666]">All {data.completedCount} results</p>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {bands.map((b) => (
                <li key={b}><Band band={b} count={data.bands[b]} /></li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}

/** Verdict band: coloured dot plus dark text, so it stays readable in every colour. */
function Band({ band, count }: { band: string; count?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-navy">
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: resultVerdictColor(band) }}
        aria-hidden="true"
      />
      {count !== undefined ? `${count} ${band}` : band}
    </span>
  )
}

function formatCount(n: number): string {
  return new Intl.NumberFormat('en-GB', { notation: n >= 10_000 ? 'compact' : 'standard' }).format(n)
}

function formatDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
