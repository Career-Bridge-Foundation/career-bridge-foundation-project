import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { disciplines } from '@/lib/disciplines-data'
import { AnnouncementComposer } from '@/components/notifications/AnnouncementComposer'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Announcements' }

// Spec 23 sections 11 and 16.4. Partner announcements (4b) are listed here
// too, with Remove (decision D6).
export default async function AnnouncementsPage() {
  try {
    await requireAdmin()
  } catch {
    redirect('/admin')
  }
  const { data: partners } = await supabaseServer.from('partners').select('id, name, status').order('name')
  return (
    <AnnouncementComposer
      scope="admin"
      partners={(partners ?? []).map((p) => ({ id: p.id as string, name: p.name as string, status: p.status as string }))}
      disciplines={disciplines.map((d) => ({ slug: d.slug, name: d.name }))}
    />
  )
}
