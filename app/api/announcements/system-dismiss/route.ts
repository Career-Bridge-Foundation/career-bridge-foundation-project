import { NextResponse } from 'next/server'
import { getCurrentUserRole } from '@/lib/auth/permissions'
import { dismissSystemBanner } from '@/lib/notifications/systemBanners'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST /api/announcements/system-dismiss { id }: dismiss a system banner
 *  (Spec 23 11.6), e.g. "partner access ended". */
export async function POST(req: Request) {
  const ctx = await getCurrentUserRole()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null
  const id = typeof body?.id === 'string' && body.id.startsWith('sys:') && body.id.length <= 200 ? body.id : null
  if (!id) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const res = await dismissSystemBanner({ userId: ctx.userId, role: ctx.role }, id)
  if (!res.ok) return NextResponse.json({ error: res.status === 404 ? 'not found' : 'could not dismiss' }, { status: res.status })
  return NextResponse.json({ success: true })
}
