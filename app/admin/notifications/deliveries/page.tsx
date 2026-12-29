import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/permissions'
import { REGISTRY } from '@/lib/notifications/registry'
import { DeliveryLog } from './_delivery-log'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Delivery log' }

export default async function DeliveriesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  try {
    await requireAdmin()
  } catch {
    redirect('/admin')
  }
  const sp = await searchParams
  const events = Object.values(REGISTRY).map((d) => ({ key: d.key, description: d.description }))
  return (
    <DeliveryLog
      events={events}
      initial={{ status: sp.status ?? '', event: sp.event ?? '', email: sp.email ?? '', userId: sp.userId ?? '' }}
    />
  )
}
