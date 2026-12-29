import { supabaseServer } from '@/lib/supabase/server'
import type { DeliveryFailuresPayload, BounceComplaintPayload } from './templates/ops'
import type { Recipient } from './notify'

// Spec 23 section 7.4: platform ops alerts. In-app to admin and super_admin,
// email to the ops address (decision D5: ops@evidentize.io). The dedupe key
// carries a time bucket, so each alert fires at most once per bucket.

type OpsEvent = 'ops.delivery_failures' | 'ops.bounce_complaint_rate'
type OpsPayload<K extends OpsEvent> = K extends 'ops.delivery_failures' ? DeliveryFailuresPayload : BounceComplaintPayload

export function opsAlertEmail(): string {
  return process.env.OPS_ALERT_EMAIL?.trim() || 'ops@evidentize.io'
}

async function adminRecipients(): Promise<Recipient[]> {
  const { data } = await supabaseServer.from('user_roles').select('user_id').in('role', ['admin', 'super_admin'])
  return [...new Set((data ?? []).map((r) => r.user_id as string))].map((userId) => ({
    userId,
    // Inbox, plus push where the admin turned it on (Slice 5). Email goes
    // to the ops address instead (decision D5).
    channels: ['in_app', 'push'],
  }))
}

export async function raiseOpsAlert<K extends OpsEvent>(eventKey: K, payload: OpsPayload<K>, dedupeKey: string): Promise<void> {
  // Imported here to avoid a load-time cycle (notify -> dispatch -> ops -> notify).
  const { notify } = await import('./notify')
  const recipients: Recipient[] = [...(await adminRecipients()), { email: opsAlertEmail(), channels: ['email'] }]
  const result = await notify({
    eventKey,
    recipients,
    partnerId: null,
    payload: payload as never,
    dedupeKey,
  })
  if (result.error) console.error('[ops] alert failed', eventKey, result.error)
}

const SENT = ['sent', 'delivered', 'delayed', 'bounced', 'complained']
const round1 = (n: number) => Math.round(n * 10) / 10

async function countDeliveries(filter: { statuses: string[]; sinceIso: string; field: 'updated_at' | 'created_at' }): Promise<number> {
  const { count } = await supabaseServer
    .from('notification_deliveries')
    .select('id', { count: 'exact', head: true })
    .eq('channel', 'email')
    .not('event_key', 'like', 'ops.%')
    .in('status', filter.statuses)
    .gte(filter.field, filter.sinceIso)
  return count ?? 0
}

/**
 * Runs after each sweep. Thresholds from section 7.4:
 *   ops.delivery_failures      failure rate above 5% over 1 hour
 *   ops.bounce_complaint_rate  bounces above 4% or complaints above 0.1% over 24 hours
 * Minimum sample sizes stop one bad address at low volume from paging anyone.
 */
export async function checkDeliveryHealth(): Promise<void> {
  const now = new Date()
  const hourAgo = new Date(now.getTime() - 3_600_000).toISOString()
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString()

  const [failed, attemptedOk] = await Promise.all([
    countDeliveries({ statuses: ['failed'], sinceIso: hourAgo, field: 'updated_at' }),
    countDeliveries({ statuses: SENT, sinceIso: hourAgo, field: 'updated_at' }),
  ])
  const attempted = failed + attemptedOk
  if (attempted >= 20 && failed / attempted > 0.05) {
    await raiseOpsAlert(
      'ops.delivery_failures',
      {
        windowLabel: 'last hour',
        failed,
        attempted,
        ratePct: round1((failed / attempted) * 100),
        mandatoryFailed: 0,
        trigger: 'rate',
      },
      `ops.delivery_failures:rate:${now.toISOString().slice(0, 13)}`,
    )
  }

  const [sent, bounced, complained] = await Promise.all([
    countDeliveries({ statuses: SENT, sinceIso: dayAgo, field: 'created_at' }),
    countDeliveries({ statuses: ['bounced'], sinceIso: dayAgo, field: 'created_at' }),
    countDeliveries({ statuses: ['complained'], sinceIso: dayAgo, field: 'created_at' }),
  ])
  if (sent >= 50 && (bounced / sent > 0.04 || complained / sent > 0.001)) {
    await raiseOpsAlert(
      'ops.bounce_complaint_rate',
      {
        sent,
        bounced,
        complained,
        bounceRatePct: round1((bounced / sent) * 100),
        complaintRatePct: Math.round((complained / sent) * 10000) / 100,
      },
      `ops.bounce_complaint_rate:${now.toISOString().slice(0, 10)}`,
    )
  }
}
