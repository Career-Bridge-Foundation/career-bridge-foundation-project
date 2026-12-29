import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Footer } from '@/components/layout/Footer'
import { PreferenceCentre } from '@/components/notifications/PreferenceCentre'
import { getCurrentUserRole } from '@/lib/auth/permissions'
import { inboxPathForRole } from '@/lib/notifications/consoles'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Notification settings' }

// Preference centre (Spec 23 section 8.1), shared by every role: /account is
// reachable from every console. Replaces the old UI-only email toggles in
// Account Settings.
export default async function NotificationSettingsPage() {
  const ctx = await getCurrentUserRole()
  if (!ctx) redirect('/auth/login?next=/account/notifications')

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-24 pt-10 sm:px-6">
        <Link
          href={inboxPathForRole(ctx.role)}
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to notifications
        </Link>
        <div className="mb-8">
          <h1 className="mb-1 text-3xl font-bold text-navy">Notification settings</h1>
          <p className="text-sm leading-relaxed text-slate-500">
            Choose how you hear about each kind of update. Locked settings keep your account secure and are required to
            use the programme.
          </p>
        </div>
        <PreferenceCentre />
      </main>
      <Footer />
    </div>
  )
}
