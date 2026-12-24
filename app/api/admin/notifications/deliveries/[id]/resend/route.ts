import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { dispatchDeliveries } from '@/lib/notifications/dispatch'

export const runtime = 'nodejs'

const RESENDABLE = ['failed', 'skipped', 'suppressed']

/**
 * POST /api/admin/notifications/deliveries/[id]/resend — re-queue a failed,
 * skipped or suppressed delivery and try it now (Spec 23 16.1). A
 * suppressed address stays suppressed until the suppression is lifted.
 * Auth emails can't be resent: their one-time link is never stored.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params

  const { data: row, error } = await supabaseServer
    .from('notification_deliveries')
    .select('id, status, retryable')
    .eq('id', id)
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'lookup failed' }, { status: 500 })
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 })
  if (!row.retryable) {
    return NextResponse.json({ error: 'this email held a one-time secret that is never stored, so it cannot be resent' }, { status: 409 })
  }
  if (!RESENDABLE.includes(row.status as string)) {
    return NextResponse.json({ error: `only ${RESENDABLE.join(', ')} deliveries can be resent (this one is ${row.status})` }, { status: 409 })
  }

  const { error: updErr } = await supabaseServer
    .from('notification_deliveries')
    .update({ status: 'queued', attempt_count: 0, next_attempt_at: null, scheduled_for: new Date().toISOString(), last_error: null })
    .eq('id', id)
    .eq('status', row.status as string)
  if (updErr) return NextResponse.json({ error: 'could not re-queue' }, { status: 500 })

  const [outcome] = await dispatchDeliveries({ ids: [id] })
  return NextResponse.json({ outcome: outcome ?? { id, status: 'queued' } })
}
