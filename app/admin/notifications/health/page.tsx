import { redirect } from 'next/navigation'
import { format, formatDistanceToNow } from 'date-fns'
import { requireAdmin } from '@/lib/auth/permissions'
import { BOUNCE_LIMIT_PCT, COMPLAINT_LIMIT_PCT, getNotificationHealth, type NotificationHealth } from '@/lib/notifications/health'
import { PageHeader, Section, StatTile } from '../../_ui'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notification health' }

const OK = '#16a34a'
const WARN = '#d97706'
const BAD = '#dc2626'

const SWEEP = {
  ok: { label: 'Running', accent: OK },
  stalled: { label: 'Stalled', accent: BAD },
  never: { label: 'Not started', accent: WARN },
} as const

// Spec 23 section 16.5.
export default async function HealthPage() {
  try {
    await requireAdmin()
  } catch {
    redirect('/admin')
  }
  let health: NotificationHealth | null = null
  try {
    health = await getNotificationHealth()
  } catch (err) {
    console.error('[admin/notifications/health]', err)
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <PageHeader title="Notification health" subtitle="Reload the page for the latest numbers." />
      {!health ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Couldn&apos;t load the health numbers. If this is a new environment, check that the notifications database migrations have been run.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile
              label="Sending"
              value={SWEEP[health.sweep.state].label}
              accent={SWEEP[health.sweep.state].accent}
              sub={health.sweep.lastSuccessAt
                ? `Last run ${formatDistanceToNow(new Date(health.sweep.lastSuccessAt), { addSuffix: true })} (${format(new Date(health.sweep.lastSuccessAt), 'd MMM, HH:mm')} UTC)`
                : 'The scheduled job has never run'}
            />
            <StatTile label="Waiting to send" value={health.queue.due} accent={health.queue.due > 100 ? WARN : OK} sub="Due now" />
            <StatTile label="Scheduled for later" value={health.queue.later} accent="#006FAD" sub="Delays, quiet hours, retries, summaries" />
            <StatTile
              label="Failed, last 24 hours"
              value={health.failed24h}
              accent={health.failed24h ? BAD : OK}
              sub={health.failed24h ? 'See the delivery log' : 'None'}
              href="/admin/notifications/deliveries?status=failed"
            />
          </div>

          <Section title="Bounces and complaints by sending domain, last 24 hours">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Domain</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Sent</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Bounced</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Complaints</th>
                  </tr>
                </thead>
                <tbody>
                  {health.domains.map((d) => (
                    <tr key={d.domain} className="border-t border-slate-100 tabular-nums">
                      <td className="px-5 py-3 text-navy">{d.domain}</td>
                      <td className="px-5 py-3 text-right text-slate-700">{d.sent}</td>
                      <Rate n={d.bounced} pct={d.bouncePct} limit={BOUNCE_LIMIT_PCT} sent={d.sent} />
                      <Rate n={d.complained} pct={d.complaintPct} limit={COMPLAINT_LIMIT_PCT} sent={d.sent} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Limits: bounces {BOUNCE_LIMIT_PCT}%, complaints {COMPLAINT_LIMIT_PCT}%. One bad address can pass a limit when few emails are sent.
            </p>
          </Section>
        </>
      )}
    </div>
  )
}

function Rate({ n, pct, limit, sent }: { n: number; pct: number; limit: number; sent: number }) {
  const over = pct > limit
  return (
    <td className={`px-5 py-3 text-right ${over ? 'font-semibold text-red-700' : 'text-slate-700'}`}>
      {sent ? `${n} (${pct}%)${over ? ', over limit' : ''}` : 'None sent'}
    </td>
  )
}
