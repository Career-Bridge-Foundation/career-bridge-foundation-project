import { InboxPage } from '@/components/notifications/InboxPage'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notifications' }

// Mentor console inbox. The layout already requires the mentor role.
export default function MentorNotificationsPage() {
  return <InboxPage role="mentor" />
}
