import { InboxPage } from '@/components/notifications/InboxPage'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notifications' }

// Partner console inbox. The layout already requires the partner role.
export default function PartnerNotificationsPage() {
  return <InboxPage role="partner" />
}
