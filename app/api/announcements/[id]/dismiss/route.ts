import { NextResponse } from 'next/server'
import { getCurrentUserRole } from '@/lib/auth/permissions'
import { dismiss } from '@/lib/notifications/announcements'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POST /api/announcements/[id]/dismiss: per-user dismissal (AC23). Critical
 *  announcements can't be dismissed before their end (409). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCurrentUserRole()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const res = await dismiss({ userId: ctx.userId, role: ctx.role, partnerId: ctx.partnerId ?? null }, id)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ success: true })
}
