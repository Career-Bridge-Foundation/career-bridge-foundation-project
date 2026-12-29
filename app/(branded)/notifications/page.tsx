import { redirect } from 'next/navigation'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import { InboxPage } from '@/components/notifications/InboxPage'
import { getCurrentUserRole } from '@/lib/auth/permissions'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notifications' }

// Candidate inbox (Spec 23 section 10.1). Staff roles have their own inbox
// inside their console; middleware keeps them there.
export default async function NotificationsPage() {
  const ctx = await getCurrentUserRole()
  if (!ctx) redirect('/auth/login?next=/notifications')

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <Header variant="solid" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-24 pt-28 sm:px-6">
        <InboxPage role={ctx.role} />
      </main>
      <Footer />
    </div>
  )
}
