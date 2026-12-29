import { NextResponse } from 'next/server'
import { getCurrentUserRole } from '@/lib/auth/permissions'
import { activeFor, type ActiveAnnouncement } from '@/lib/notifications/announcements'
import { partnerAccessEnded, termsRequired } from '@/lib/notifications/systemBanners'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const RANK = { critical: 0, warning: 1, info: 2 } as const

/** GET /api/announcements/active: banners for the signed-in viewer, most
 *  severe first, without ones they dismissed (Spec 23 section 11). Authored
 *  announcements plus system banners (11.6), marked system: true. A
 *  candidate with terms outstanding gets that banner only: this route is
 *  exempt from the terms gate, so it must not show them anything else. */
export async function GET() {
  const ctx = await getCurrentUserRole()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const viewer = { userId: ctx.userId, role: ctx.role, partnerId: ctx.partnerId ?? null }
  let terms: Awaited<ReturnType<typeof termsRequired>>
  try {
    terms = await termsRequired(viewer)
  } catch (err) {
    // Can't tell whether the gate applies, so show nothing rather than leak.
    console.error('[announcements/active] terms check failed', err)
    return NextResponse.json({ items: [] }, { headers: { 'Cache-Control': 'no-store' } })
  }
  // Each source fails on its own: a banner problem never breaks the page.
  const [authored, system] = terms ? [[], [terms]] : await Promise.all([
    activeFor(viewer).catch((err) => {
      console.error('[announcements/active] announcements failed', err)
      return [] as ActiveAnnouncement[]
    }),
    partnerAccessEnded(viewer).catch((err) => {
      console.error('[announcements/active] system banners failed', err)
      return []
    }),
  ])
  const items = [
    ...authored,
    // The dismissal keys stay on the server.
    ...system.map((b) => {
      const rest: Partial<typeof b> = { ...b }
      delete rest.keys
      return rest as ActiveAnnouncement & { system: true }
    }),
  ].sort((a, b) => RANK[a.severity] - RANK[b.severity])
  return NextResponse.json({ items }, { headers: { 'Cache-Control': 'no-store' } })
}
