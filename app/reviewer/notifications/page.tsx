import { InboxPage } from '@/components/notifications/InboxPage'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notifications' }

// Reviewer inbox. Middleware already requires the reviewer role for /reviewer.
export default function ReviewerNotificationsPage() {
  return <InboxPage role="reviewer" />
}
