import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/permissions'
import { CATEGORIES, CHANNELS, type Channel } from '@/lib/notifications/categories'
import { hasPreview } from '@/lib/notifications/preview'
import { REGISTRY, type EventDef } from '@/lib/notifications/registry'
import { PageHeader, Section } from '../../_ui'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notification types' }

const CHANNEL_LABEL: Record<Channel, string> = { in_app: 'In-app', email: 'Email', push: 'Push' }

// Spec 23 section 16.3: read-only, built from the registry itself so it
// can't drift from what the platform sends.
export default async function RegistryPage() {
  try {
    await requireAdmin()
  } catch {
    redirect('/admin')
  }
  const events = Object.values(REGISTRY) as EventDef<never>[]
  const groups = Object.values(CATEGORIES)
    .map((category) => ({ category, events: events.filter((e) => e.category === category.key) }))
    .filter((g) => g.events.length)

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <PageHeader title="Notification types" subtitle={`All ${events.length} notifications the platform can send. Read-only.`} />
      {groups.map(({ category, events: list }) => (
        <Section key={category.key} title={`${category.label} (${list.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold">Event</th>
                  {CHANNELS.map((c) => <th key={c} scope="col" className="w-28 px-3 py-2.5 font-semibold">{CHANNEL_LABEL[c]}</th>)}
                  <th scope="col" className="w-32 px-5 py-2.5 font-semibold">Template</th>
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.key} className="border-t border-slate-100 align-top">
                    <td className="px-5 py-3">
                      <span className="font-mono text-xs text-navy">{e.key}</span>
                      <p className="mt-0.5 text-xs text-slate-500">{e.description}</p>
                    </td>
                    {CHANNELS.map((c) => {
                      const used = e.channels.includes(c) && category.channels.includes(c)
                      const required = category.mandatory.includes(c)
                      const on = (e.defaultOn ?? category.defaultOn).includes(c)
                      return (
                        <td key={c} className="px-3 py-3 text-xs">
                          {!used ? <span className="text-slate-400">Not used</span>
                            : required ? <span className="font-semibold text-navy">Required</span>
                            : on ? <span className="text-slate-700">On by default</span>
                            : <span className="text-slate-500">Off by default</span>}
                        </td>
                      )
                    })}
                    <td className="px-5 py-3 text-xs">
                      {hasPreview(e.key) && (
                        <a
                          href={`/api/admin/notifications/preview?event=${encodeURIComponent(e.key)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Preview the ${e.key} email (opens in a new tab)`}
                          className="font-medium text-blue underline underline-offset-2"
                        >
                          Preview email
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ))}
    </div>
  )
}
