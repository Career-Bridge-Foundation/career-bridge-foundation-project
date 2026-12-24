import { NextResponse } from 'next/server'
import { supabaseServer } from '@/lib/supabase/server'
import { verifyStandardWebhook } from '@/lib/notifications/signatures'
import { addSuppression } from '@/lib/notifications/suppression'

export const runtime = 'nodejs'

/**
 * POST /api/webhooks/resend — Resend delivery events (Spec 23 section 9.3).
 * Verified with RESEND_WEBHOOK_SECRET (Svix) on the raw body before parsing.
 *
 *   email.sent / email.delivered / email.delivery_delayed  -> delivery status
 *   email.bounced     -> 'bounced'; a permanent bounce suppresses the address
 *                        for all email, mandatory included
 *   email.complained  -> 'complained'; suppresses all non-mandatory email
 *
 * Unknown event types and unknown message ids get 200, so Resend doesn't
 * keep retrying something we will never match.
 */

type ResendEvent = {
  type?: string
  data?: {
    email_id?: string
    to?: string[] | string
    bounce?: { type?: string; subType?: string; message?: string }
  }
}

// Status only moves forward; bounces and complaints always apply.
const RANK: Record<string, number> = { sending: 0, queued: 0, sent: 1, delayed: 2, delivered: 3, bounced: 4, complained: 5 }
const STATUS_FOR: Record<string, string> = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
}

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) {
    console.error('[webhooks/resend] RESEND_WEBHOOK_SECRET is not set')
    return NextResponse.json({ error: 'not configured' }, { status: 500 })
  }

  const payload = await request.text()
  const verified = verifyStandardWebhook({
    payload,
    id: request.headers.get('svix-id'),
    timestamp: request.headers.get('svix-timestamp'),
    signatureHeader: request.headers.get('svix-signature'),
    secret,
  })
  if (!verified.ok) return NextResponse.json({ error: verified.reason }, { status: 401 })

  let event: ResendEvent
  try {
    event = JSON.parse(payload)
  } catch {
    return NextResponse.json({ error: 'invalid JSON' }, { status: 400 })
  }

  const next = event.type ? STATUS_FOR[event.type] : undefined
  const messageId = event.data?.email_id
  if (!next || !messageId) return NextResponse.json({ ignored: true })

  const { data: delivery, error } = await supabaseServer
    .from('notification_deliveries')
    .select('id, status, recipient_email, recipient_user_id')
    .eq('provider_message_id', messageId)
    .maybeSingle()
  if (error) {
    console.error('[webhooks/resend] lookup failed', error.message)
    return NextResponse.json({ error: 'lookup failed' }, { status: 500 }) // Resend retries
  }

  const terminal = next === 'bounced' || next === 'complained'
  if (delivery && (terminal || (RANK[next] ?? 0) > (RANK[delivery.status as string] ?? 0))) {
    const patch: Record<string, unknown> = { status: next }
    if (next === 'bounced') patch.last_error = `bounce: ${event.data?.bounce?.type ?? 'unknown'} ${event.data?.bounce?.subType ?? ''}`.trim()
    if (next === 'complained') patch.last_error = 'complaint'
    const { error: updErr } = await supabaseServer.from('notification_deliveries').update(patch).eq('id', delivery.id)
    if (updErr) {
      console.error('[webhooks/resend] status update failed', updErr.message)
      return NextResponse.json({ error: 'update failed' }, { status: 500 })
    }
  }

  if (terminal) {
    // The address comes from the event itself, so mail we didn't log (e.g.
    // the dev route) still updates suppression.
    const to = Array.isArray(event.data?.to) ? event.data?.to[0] : event.data?.to
    const address = to ?? (delivery?.recipient_email as string | null) ?? (await emailForUser(delivery?.recipient_user_id as string | null))
    // A transient (soft) bounce is not a dead address: no suppression.
    const hardBounce = next === 'bounced' && !/^(transient|temporary)$/i.test(event.data?.bounce?.type ?? '')
    if (address && (hardBounce || next === 'complained')) {
      try {
        await addSuppression({ email: address, scope: 'global', reason: hardBounce ? 'hard_bounce' : 'complaint' })
      } catch (err) {
        console.error('[webhooks/resend] suppression failed', err)
        return NextResponse.json({ error: 'suppression failed' }, { status: 500 })
      }
    }
  }

  return NextResponse.json({ ok: true })
}

async function emailForUser(userId: string | null): Promise<string | null> {
  if (!userId) return null
  const { data } = await supabaseServer.auth.admin.getUserById(userId)
  return data?.user?.email ?? null
}
