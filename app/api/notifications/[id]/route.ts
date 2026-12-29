import { NextRequest, NextResponse } from 'next/server'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'

export const runtime = 'nodejs'

/**
 * PATCH /api/notifications/[id] — { read?: boolean, archived?: boolean }.
 * Owner only: the update runs through the user's RLS client, and a database
 * trigger allows a user to change read_at and archived_at only.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session
  const { id } = await params

  let body: { read?: unknown; archived?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'invalid JSON body' }, { status: 400 })
  }

  const patch: Record<string, string | null> = {}
  const now = new Date().toISOString()
  if (typeof body.read === 'boolean') patch.read_at = body.read ? now : null
  if (typeof body.archived === 'boolean') {
    patch.archived_at = body.archived ? now : null
    if (body.archived) patch.read_at = patch.read_at ?? now
  }
  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: 'nothing to update: send read and/or archived' }, { status: 400 })
  }

  const { data, error } = await session.supabase
    .from('notifications')
    .update(patch)
    .eq('id', id)
    .eq('recipient_user_id', session.userId)
    .select('id, read_at, archived_at')
    .maybeSingle()

  if (error) {
    console.error('[notifications PATCH]', error.message)
    return NextResponse.json({ error: 'could not update notification' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 })
  return NextResponse.json({ notification: data })
}
