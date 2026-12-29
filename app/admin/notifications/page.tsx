import Link from 'next/link'
import { redirect } from 'next/navigation'
import { InboxPage } from '@/components/notifications/InboxPage'
import { getCurrentUserRole } from '@/lib/auth/permissions'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notifications' }

// Staff inbox (admin, super_admin, content_developer). Admins also get the
// delivery log, suppressions, announcements, health and registry (Spec 23 sections 11, 16).
export default async function AdminNotificationsPage() {
  const ctx = await getCurrentUserRole()
  if (!ctx) redirect('/auth/login?next=/admin/notifications')
  const isAdmin = ctx.role === 'admin' || ctx.role === 'super_admin'

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      {isAdmin && (
        <nav aria-label="Notification tools" className="flex flex-wrap gap-2 text-sm">
          <Link href="/admin/notifications/deliveries" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-navy hover:bg-slate-50">
            Delivery log
          </Link>
          <Link href="/admin/notifications/suppressions" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-navy hover:bg-slate-50">
            Suppressions
          </Link>
          <Link href="/admin/notifications/announcements" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-navy hover:bg-slate-50">
            Announcements
          </Link>
          <Link href="/admin/notifications/health" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-navy hover:bg-slate-50">
            Health
          </Link>
          <Link href="/admin/notifications/registry" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-navy hover:bg-slate-50">
            Notification types
          </Link>
        </nav>
      )}
      <InboxPage role={ctx.role} />
    </div>
  )
}
