import { NextResponse } from 'next/server'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'

export const runtime = 'nodejs'

/** POST /api/notifications/read-all — marks every unread inbox item read. */
export async function POST() {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session

  const { error, count } = await session.supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() }, { count: 'exact' })
    .eq('recipient_user_id', session.userId)
    .is('read_at', null)

  if (error) {
    console.error('[notifications read-all]', error.message)
    return NextResponse.json({ error: 'could not mark notifications read' }, { status: 500 })
  }
  return NextResponse.json({ updated: count ?? 0 })
}
