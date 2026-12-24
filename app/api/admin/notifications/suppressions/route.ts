import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { hashEmail, liftSuppression } from '@/lib/notifications/suppression'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/notifications/suppressions — ?email= (looked up by hash),
 *   ?include=lifted, ?before=<ISO created_at>, ?limit=1..100.
 * DELETE /api/admin/notifications/suppressions — { id, reason } lifts one,
 *   recording who and why (Spec 23 9.3.5).
 */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const sp = req.nextUrl.searchParams
  const email = sp.get('email')?.trim()
  const before = sp.get('before')
  const limit = Math.min(100, Math.max(1, Number(sp.get('limit')) || 50))
  if (before && Number.isNaN(Date.parse(before))) return NextResponse.json({ error: 'invalid cursor' }, { status: 400 })

  let q = supabaseServer
    .from('email_suppressions')
    .select('id, email_hash, scope, category, reason, created_at, lifted_at, lifted_by, lifted_reason')
    .order('created_at', { ascending: false })
    .limit(limit + 1)
  if (email) q = q.eq('email_hash', hashEmail(email))
  if (sp.get('include') !== 'lifted') q = q.is('lifted_at', null)
  if (before) q = q.lt('created_at', before)

  const { data, error } = await q
  if (error) return NextResponse.json({ error: 'could not load suppressions' }, { status: 500 })
  const rows = data ?? []
  const items = rows.slice(0, limit)
  return NextResponse.json({ items, nextCursor: rows.length > limit ? items[items.length - 1].created_at : null })
}

export async function DELETE(req: NextRequest) {
  let ctx
  try {
    ctx = await requireAdmin()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const body = (await req.json().catch(() => null)) as { id?: unknown; reason?: unknown } | null
  const id = typeof body?.id === 'string' ? body.id : null
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  if (reason.length < 3) return NextResponse.json({ error: 'a reason is required to lift a suppression' }, { status: 400 })

  const result = await liftSuppression({ id, liftedBy: ctx.userId, reason: reason.slice(0, 500) })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.error?.includes('not found') ? 404 : 500 })
  return NextResponse.json({ success: true })
}
