import { redirect } from 'next/navigation'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import { createClient } from '@/lib/supabase/server'
import { getTalentDashboard, type TalentDashboard } from '@/lib/talent/dashboard'
import { DashboardView } from './_dashboard-view'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Dashboard' }

/**
 * Talent Dashboard: where a talent lands after signing in on their partner's
 * subdomain (middleware.ts routes "/" here for candidates). It answers "what
 * do I do next?": unfinished work, a few suggestions, then progress. It never
 * lists the catalogue; that lives on the discipline pages.
 *
 * Staff roles never get here: middleware keeps them in their own console.
 */
export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=/dashboard')

  let data: TalentDashboard | null = null
  try {
    data = await getTalentDashboard(user.id)
  } catch (err) {
    console.error('[dashboard] failed to load', err)
  }

  const firstName =
    (data?.fullName ?? (user.user_metadata?.full_name as string | undefined) ?? '').trim().split(' ')[0] || null

  return (
    <div className="flex min-h-screen flex-col bg-grey-bg">
      <Header variant="solid" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-24 pt-28">
        <DashboardView data={data} firstName={firstName} />
      </main>
      <Footer />
    </div>
  )
}
