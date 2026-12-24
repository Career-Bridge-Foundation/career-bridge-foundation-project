import Link from 'next/link'
import { Megaphone, Settings2 } from 'lucide-react'
import { InboxPage } from '@/components/notifications/InboxPage'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notifications' }

// Partner console inbox. The layout already requires the partner role.
export default function PartnerNotificationsPage() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <Link
          href="/partner/notifications/announcements"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-navy hover:bg-slate-50"
        >
          <Megaphone size={16} aria-hidden="true" />
          Programme announcements
        </Link>
        <Link
          href="/partner/notifications/settings"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-navy hover:bg-slate-50"
        >
          <Settings2 size={16} aria-hidden="true" />
          Programme notification settings
        </Link>
      </div>
      <InboxPage role="partner" />
    </div>
  )
}
