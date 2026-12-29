import { supabaseServer } from '@/lib/supabase/server'
import { resolveBrand } from './brand'

// Spec 23 section 16.5: numbers for the admin health panel. A count that
// can't be read throws, so the page says so instead of showing a healthy 0.

const STALL_MINUTES = 10 // same as notifications_check_dispatcher_stall()
const SENT = ['sent', 'delivered', 'delayed', 'bounced', 'complained']
// Alert thresholds, section 7.4.
export const BOUNCE_LIMIT_PCT = 4
export const COMPLAINT_LIMIT_PCT = 0.1

export type DomainHealth = { domain: string; sent: number; bounced: number; complained: number; bouncePct: number; complaintPct: number }

export type NotificationHealth = {
  /** never: no sweep has run, so the scheduler isn't on yet. */
  sweep: { state: 'ok' | 'stalled' | 'never'; lastSuccessAt: string | null }
  /** due: should have gone already. later: held for quiet hours, a delay, a retry or a summary. */
  queue: { due: number; later: number }
  failed24h: number
  domains: DomainHealth[]
}

const deliveries = () => supabaseServer.from('notification_deliveries').select('id', { count: 'exact', head: true })

async function read(q: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> {
  const { count, error } = await q
  // A head request reports a missing table with a null count and an empty message.
  if (error || count === null) throw new Error(error?.message || 'count unavailable')
  return count
}

export async function getNotificationHealth(now = new Date()): Promise<NotificationHealth> {
  const nowIso = now.toISOString()
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString()

  const [heartbeat, partners, neutral, waiting, due, failed24h] = await Promise.all([
    supabaseServer.from('notification_dispatch_heartbeat').select('last_success_at').eq('id', 1).maybeSingle(),
    supabaseServer.from('partners').select('email_sender_domain').not('email_sender_domain', 'is', null),
    resolveBrand(null),
    read(deliveries().in('status', ['queued', 'scheduled'])),
    // Summary rows (digest_key) go out with the digest run, not the sweep.
    read(
      deliveries()
        .in('status', ['queued', 'scheduled'])
        .is('digest_key', null)
        .or(`next_attempt_at.lte.${nowIso},and(next_attempt_at.is.null,scheduled_for.lte.${nowIso})`),
    ),
    read(deliveries().eq('status', 'failed').gte('updated_at', dayAgo)),
  ])
  if (heartbeat.error) throw new Error(heartbeat.error.message)
  if (partners.error) throw new Error(partners.error.message)

  const last = (heartbeat.data?.last_success_at as string | null) ?? null
  const names = [
    ...new Set([
      neutral.senderDomain,
      ...(partners.data ?? []).map((p) => (p.email_sender_domain as string).trim().toLowerCase()).filter(Boolean),
    ]),
  ]
  const domains = await Promise.all(
    names.map(async (domain): Promise<DomainHealth> => {
      const count = (statuses: string[]) =>
        read(deliveries().eq('channel', 'email').eq('sender_domain', domain).in('status', statuses).gte('created_at', dayAgo))
      const [sent, bounced, complained] = await Promise.all([count(SENT), count(['bounced']), count(['complained'])])
      const pct = (n: number) => (sent ? Math.round((n / sent) * 10_000) / 100 : 0)
      return { domain, sent, bounced, complained, bouncePct: pct(bounced), complaintPct: pct(complained) }
    }),
  )

  return {
    sweep: {
      state: !last ? 'never' : now.getTime() - Date.parse(last) > STALL_MINUTES * 60_000 ? 'stalled' : 'ok',
      lastSuccessAt: last,
    },
    queue: { due, later: Math.max(0, waiting - due) },
    failed24h,
    domains: domains.sort((a, b) => b.sent - a.sent),
  }
}
