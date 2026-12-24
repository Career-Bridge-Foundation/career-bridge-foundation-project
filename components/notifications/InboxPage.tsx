import { categoriesForRole } from '@/lib/notifications/categories'
import { PREFERENCES_PATH } from '@/lib/notifications/consoles'
import { NotificationInbox } from './NotificationInbox'

// Server wrapper: works out the filter chips for the viewer's role, so each
// console's /notifications page is a one-liner.
export function InboxPage({ role }: { role: string }) {
  const categories = categoriesForRole(role).map((c) => ({ key: c.key, label: c.label }))
  return <NotificationInbox categories={categories} settingsHref={PREFERENCES_PATH} />
}
