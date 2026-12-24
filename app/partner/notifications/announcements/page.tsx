import { redirect } from 'next/navigation'
import { requirePartner } from '@/lib/auth/permissions'
import { disciplinesInRange, getPartnerDisciplineRange } from '@/lib/partners/disciplineRange'
import { AnnouncementComposer } from '@/components/notifications/AnnouncementComposer'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Programme announcements' }

// Spec 23 Slice 4b: partner admins write announcements for their own
// candidates and mentors. Saves through /api/partner/announcements.
export default async function PartnerAnnouncementsPage() {
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    redirect('/auth/login?next=/partner/notifications/announcements')
  }
  const range = await getPartnerDisciplineRange(ctx.partnerId!).catch(() => ({ slugs: [] }))
  return <AnnouncementComposer scope="partner" disciplines={disciplinesInRange(range).map((d) => ({ slug: d.slug, name: d.name }))} />
}
