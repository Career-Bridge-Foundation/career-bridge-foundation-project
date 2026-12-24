import { NextRequest, NextResponse } from 'next/server'
import { isCategoryKey } from '@/lib/notifications/categories'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/notifications — the signed-in user's inbox (Spec 23 section 10).
 *   ?filter=all | unread | <category key>   default all
 *   ?archived=1                            archived items instead
 *   ?before=<ISO created_at>               cursor from nextCursor
 *   ?limit=1..50                           default 20
 * Reads through the user's RLS client: only their own rows come back.
 */
export async function GET(req: NextRequest) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session

  const sp = req.nextUrl.searchParams
  const filter = sp.get('filter') ?? 'all'
  const archived = sp.get('archived') === '1'
  const before = sp.get('before')
  const limit = Math.min(50, Math.max(1, Number(sp.get('limit')) || 20))

  if (filter !== 'all' && filter !== 'unread' && !isCategoryKey(filter)) {
    return NextResponse.json({ error: 'unknown filter' }, { status: 400 })
  }
  if (before && Number.isNaN(Date.parse(before))) {
    return NextResponse.json({ error: 'invalid cursor' }, { status: 400 })
  }

  let q = session.supabase
    .from('notifications')
    .select('id, event_key, category, title, body, action_url, severity, collapse_count, read_at, archived_at, created_at')
    .eq('recipient_user_id', session.userId)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order('created_at', { ascending: false })
    .limit(limit + 1)

  q = archived ? q.not('archived_at', 'is', null) : q.is('archived_at', null)
  if (filter === 'unread') q = q.is('read_at', null)
  else if (filter !== 'all') q = q.eq('category', filter)
  if (before) q = q.lt('created_at', before)

  const { data, error } = await q
  if (error) {
    console.error('[notifications GET]', error.message)
    return NextResponse.json({ error: 'could not load notifications' }, { status: 500 })
  }

  const rows = data ?? []
  const items = rows.slice(0, limit)
  return NextResponse.json({
    items,
    nextCursor: rows.length > limit ? items[items.length - 1].created_at : null,
  })
}
