import { supabaseServer } from '@/lib/supabase/server'
import { notify, type Recipient } from './notify'
import type { Channel } from './categories'
import { opsAlertEmail } from './ops'
import { partnerOpsRecipients } from './partnerOps'
import { disciplineLabel } from './context'
import type { OpsAlertPayload } from './templates/opsAlerts'

// Spec 23 section 7.4, Slice 4: platform ops alerts, plus the partner alerts
// and waitlist notices raised alongside them. Every function fails soft.
//
// Raised where they happen:
//   evaluation_failures    lib/notifications/evaluation.ts, on every
//                          evaluation.failed: a Claude API error alerts at
//                          once; otherwise when the last hour's failure rate
//                          reaches EVAL_RATE with at least EVAL_MIN failures
//   certifier_failures     certifier/issue, revokeSupersededCredential
//   stripe_webhook_failures  webhooks/stripe/[partnerId], with
//                          partner.stripe_webhook_failing to that partner
//   vapi_failures          debrief/[id]/process, debrief/vapi-webhook
//   partner_created        admin/partner-invites
//   waitlist_signup        api/waitlist, with waitlist.confirmed
// Swept hourly (from /api/internal/notifications/reminders):
//   partner_config_incomplete   Mondays, once a week
//   partner.email_deliverability  once a day per partner at most
//
// Each alert fires at most once per time bucket (its dedupe key), so a
// failing dependency produces one alert an hour, not one per request.

const EVAL_RATE = 0.2
const EVAL_MIN = 3
const HOUR = 3_600_000
const hourBucket = (d = new Date()) => d.toISOString().slice(0, 13)
const dayBucket = (d = new Date()) => d.toISOString().slice(0, 10)

const soft = (tag: string) => (err: unknown) => console.error(`[ops-alerts] ${tag} failed`, err)

async function adminIds(): Promise<string[]> {
  const { data } = await supabaseServer.from('user_roles').select('user_id').in('role', ['admin', 'super_admin'])
  return [...new Set((data ?? []).map((r) => r.user_id as string))]
}

type OpsKey =
  | 'ops.evaluation_failures' | 'ops.certifier_failures' | 'ops.stripe_webhook_failures'
  | 'ops.vapi_failures' | 'ops.partner_created' | 'ops.partner_config_incomplete' | 'ops.partner_announcement'

const EMAILED: OpsKey[] = ['ops.evaluation_failures', 'ops.certifier_failures', 'ops.stripe_webhook_failures']

async function raise(eventKey: OpsKey, payload: OpsAlertPayload, dedupeKey: string, exceptUserId?: string | null) {
  const recipients: Recipient[] = (await adminIds())
    .filter((id) => id !== exceptUserId)
    // Inbox, plus push where the admin turned it on (Slice 5). Email goes to
    // the ops address instead (decision D5).
    .map((userId) => ({ userId, channels: ['in_app', 'push'] as Channel[] }))
  if (EMAILED.includes(eventKey)) recipients.push({ email: opsAlertEmail(), channels: ['email'] })
  if (!recipients.length) return
  const res = await notify({ eventKey, recipients, partnerId: null, payload, dedupeKey })
  if (res.error) console.error('[ops-alerts] notify failed', eventKey, res.error)
}

async function countEvents(eventKey: string, sinceIso: string): Promise<number> {
  const { count } = await supabaseServer
    .from('notification_events')
    .select('id', { count: 'exact', head: true })
    .eq('event_key', eventKey)
    .gte('occurred_at', sinceIso)
  return count ?? 0
}

// ── Evaluation ───────────────────────────────────────────────

export type EvaluationFailureCause = 'claude_api' | 'empty_response' | 'unexpected_response' | 'parse' | 'rubric' | 'other'

const CAUSE_LABEL: Record<EvaluationFailureCause, string> = {
  claude_api: 'Claude API error',
  empty_response: 'Claude returned an empty response',
  unexpected_response: 'Claude returned an unexpected response type',
  parse: 'Evaluation JSON could not be parsed',
  rubric: 'No active rubric for the simulation',
  other: 'Other evaluation error',
}

/** Call after evaluation.failed has been recorded for the session. */
export async function reportEvaluationFailure(args: { cause: EvaluationFailureCause; slug: string }): Promise<void> {
  try {
    const now = new Date()
    if (args.cause === 'claude_api') {
      await raise('ops.evaluation_failures', {
        title: 'Claude API errors are failing evaluations',
        body: `An evaluation for ${args.slug} failed because the Claude API call errored. Candidates see "evaluation failed" and can retry.`,
        rows: [{ label: 'Cause', value: CAUSE_LABEL.claude_api }, { label: 'Simulation', value: args.slug }],
        actionPath: '/admin/analytics',
        severity: 'critical',
      }, `ops.evaluation_failures:claude:${hourBucket(now)}`)
      return
    }
    const since = new Date(now.getTime() - HOUR).toISOString()
    const [failed, completed] = await Promise.all([countEvents('evaluation.failed', since), countEvents('evaluation.completed', since)])
    const rate = failed / Math.max(1, failed + completed)
    if (failed < EVAL_MIN || rate < EVAL_RATE) return
    const pct = Math.round(rate * 1000) / 10
    await raise('ops.evaluation_failures', {
      title: `${pct}% of evaluations failed in the last hour`,
      body: `${failed} failed and ${completed} completed. The latest failure: ${CAUSE_LABEL[args.cause].toLowerCase()} (${args.slug}).`,
      rows: [
        { label: 'Failed', value: String(failed) },
        { label: 'Completed', value: String(completed) },
        { label: 'Latest cause', value: CAUSE_LABEL[args.cause] },
      ],
      actionPath: '/admin/analytics',
      severity: 'critical',
    }, `ops.evaluation_failures:rate:${hourBucket(now)}`)
  } catch (err) {
    soft('evaluation')(err)
  }
}

// ── Certifier ────────────────────────────────────────────────

export async function reportCertifierFailure(args: {
  stage: 'issue' | 'delete'
  detail: string
  /** credential_issuances id, for a delete left for manual retry. */
  issuanceId?: string | null
}): Promise<void> {
  try {
    await raise('ops.certifier_failures', args.stage === 'issue'
      ? {
          title: 'Certifier credential issuing is failing',
          body: `A credential couldn't be issued: ${args.detail}. The candidate was told to try again, and the issuance is recorded as failed.`,
          rows: [{ label: 'Stage', value: 'Issue' }, { label: 'Detail', value: args.detail }],
          actionPath: '/admin/users',
          severity: 'critical',
        }
      : {
          title: 'A superseded credential couldn’t be deleted in Certifier',
          body: `It is revoked in Evidentize but still live in Certifier, and needs deleting by hand. ${args.detail}.`,
          rows: [
            { label: 'Stage', value: 'Delete (manual retry needed)' },
            ...(args.issuanceId ? [{ label: 'Issuance id', value: args.issuanceId }] : []),
            { label: 'Detail', value: args.detail },
          ],
          severity: 'warning',
        },
      // Issue failures: one an hour. Each stranded delete needs its own fix.
      args.stage === 'issue' ? `ops.certifier_failures:issue:${hourBucket()}` : `ops.certifier_failures:delete:${args.issuanceId ?? hourBucket()}`)
  } catch (err) {
    soft('certifier')(err)
  }
}

// ── Stripe webhooks ──────────────────────────────────────────

export async function reportStripeWebhookFailure(args: {
  partnerId: string
  kind: 'signature' | 'processing'
  detail: string
}): Promise<void> {
  try {
    const { data: partner } = await supabaseServer.from('partners').select('name').eq('id', args.partnerId).maybeSingle()
    const name = (partner?.name as string | null) ?? args.partnerId
    await raise('ops.stripe_webhook_failures', {
      title: `Stripe webhook failing for ${name}`,
      body: args.kind === 'signature'
        ? 'Events are being rejected: the signature doesn’t match the signing secret saved in partner_stripe_config. Purchases are not being credited.'
        : `Signatures match but processing failed: ${args.detail}. Stripe will retry, but purchases are not being credited until it succeeds.`,
      rows: [{ label: 'Partner', value: name }, { label: 'Failure', value: args.kind }, { label: 'Detail', value: args.detail }],
      actionPath: '/admin/partners',
      severity: 'critical',
    }, `ops.stripe_webhook_failures:${args.partnerId}:${args.kind}:${hourBucket()}`)

    const ids = await partnerOpsRecipients(args.partnerId)
    if (ids.length) {
      await notify({
        eventKey: 'partner.stripe_webhook_failing',
        recipients: ids.map((userId) => ({ userId })),
        partnerId: args.partnerId,
        subject: { type: 'partner', id: args.partnerId },
        payload: { kind: args.kind },
        // Partners hear about it once a day, not hourly.
        dedupeKey: `partner.stripe_webhook_failing:${args.partnerId}:${args.kind}:${dayBucket()}`,
      })
    }
  } catch (err) {
    soft('stripe')(err)
  }
}

// ── Voice debriefs ───────────────────────────────────────────

export async function reportVapiFailure(args: { stage: string; debriefId?: string | null; detail: string }): Promise<void> {
  try {
    await raise('ops.vapi_failures', {
      title: 'Voice debrief processing failed',
      body: `${args.stage}: ${args.detail}.`,
      rows: [{ label: 'Stage', value: args.stage }, ...(args.debriefId ? [{ label: 'Debrief', value: args.debriefId }] : [])],
      severity: 'warning',
    }, `ops.vapi_failures:${args.stage}:${hourBucket()}`)
  } catch (err) {
    soft('vapi')(err)
  }
}

// ── Partners ─────────────────────────────────────────────────

export async function notifyPartnerCreated(args: { partnerId: string; name: string; invitedEmail: string; actorUserId: string }): Promise<void> {
  try {
    await raise('ops.partner_created', {
      title: `New partner: ${args.name}`,
      body: `Invite sent to ${args.invitedEmail}.`,
      actionPath: '/admin/partners',
      severity: 'info',
    }, `ops.partner_created:${args.partnerId}`, args.actorUserId)
  } catch (err) {
    soft('partner_created')(err)
  }
}

// ── Partner announcements (Slice 4b, decision D6) ────────────

/** Admins see every partner announcement as it is published or scheduled. */
export async function notifyPartnerAnnouncement(args: { announcementId: string; partnerId: string; title: string; status: 'live' | 'scheduled'; startsAt: string; reach: string }): Promise<void> {
  try {
    const { data: partner } = await supabaseServer.from('partners').select('name').eq('id', args.partnerId).maybeSingle()
    const name = (partner?.name as string | null) ?? 'A partner'
    await raise('ops.partner_announcement', {
      title: `${name} ${args.status === 'live' ? 'published' : 'scheduled'} an announcement`,
      body: `"${args.title}" to ${args.reach}. Remove it from Announcements if it shouldn't be there.`,
      actionPath: '/admin/notifications/announcements',
      severity: 'info',
    }, `ops.partner_announcement:${args.announcementId}`)
  } catch (err) {
    soft('partner_announcement')(err)
  }
}

/** Partner admins are told when an admin removes their announcement. */
export async function notifyAnnouncementRemoved(args: { partnerId: string; title: string; announcementId: string; supportEmail: string }): Promise<void> {
  try {
    const { data } = await supabaseServer.from('user_roles').select('user_id').eq('role', 'partner').eq('partner_id', args.partnerId)
    const ids = [...new Set((data ?? []).map((r) => r.user_id as string))]
    if (!ids.length) return
    await notify({
      eventKey: 'partner.announcement_removed',
      recipients: ids.map((userId) => ({ userId })),
      partnerId: args.partnerId,
      subject: { type: 'announcement_removed', id: args.announcementId },
      payload: { title: args.title, supportEmail: args.supportEmail },
      dedupeKey: `partner.announcement_removed:${args.announcementId}`,
    })
  } catch (err) {
    soft('announcement_removed')(err)
  }
}

// ── Waitlist ─────────────────────────────────────────────────

export async function notifyWaitlistSignup(args: { email: string; discipline: string; timeLabel: string }): Promise<void> {
  try {
    const discipline = disciplineLabel(args.discipline)
    await notify({
      eventKey: 'waitlist.confirmed',
      recipients: [{ email: args.email }],
      partnerId: null,
      subject: { type: 'waitlist', id: `${args.email}:${args.discipline}` },
      payload: { discipline, timeLabel: args.timeLabel },
      // The route is public and discipline is free text, so one confirmation
      // per address per day at most: the form can't be used to flood an inbox.
      dedupeKey: `waitlist.confirmed:${args.email}:${dayBucket()}`,
    })
    const ids = await adminIds()
    if (ids.length) {
      await notify({
        eventKey: 'ops.waitlist_signup',
        recipients: ids.map((userId) => ({ userId, channels: ['in_app'] })),
        partnerId: null,
        payload: { discipline, timeLabel: args.timeLabel },
        dedupeKey: `ops.waitlist_signup:${args.email}:${args.discipline}`,
      })
    }
  } catch (err) {
    soft('waitlist')(err)
  }
}

// ── Hourly sweep ─────────────────────────────────────────────

type ResendDomain = { name: string; status: string }

/** Resend domain statuses, or null if the API key can't list domains (a
 *  sending-only key gets 401): the unverified check is then skipped. */
async function resendDomains(): Promise<Map<string, string> | null> {
  const key = process.env.RESEND_API_KEY
  if (!key) return null
  try {
    const res = await fetch('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' })
    if (!res.ok) {
      console.warn('[ops-alerts] Resend domains list unavailable', res.status)
      return null
    }
    const body = (await res.json()) as { data?: ResendDomain[] }
    return new Map((body.data ?? []).map((d) => [d.name.toLowerCase(), d.status]))
  } catch (err) {
    console.warn('[ops-alerts] Resend domains list failed', err)
    return null
  }
}

const SENT = ['sent', 'delivered', 'delayed', 'bounced', 'complained']
const DELIVERABILITY_MIN_SENT = 20
const BOUNCE_PCT = 4
const COMPLAINT_PCT = 0.1
const round1 = (n: number) => Math.round(n * 10) / 10

export type OpsSweepResult = { configChecked: boolean; incomplete: number; deliverabilityAlerts: number; domainsChecked: boolean }

export async function runOpsSweep(now = new Date()): Promise<OpsSweepResult> {
  const r: OpsSweepResult = { configChecked: false, incomplete: 0, deliverabilityAlerts: 0, domainsChecked: false }
  const { data: partners } = await supabaseServer
    .from('partners')
    .select('id, name, contact_email, email_sender_domain')
    .eq('status', 'approved')
  if (!partners?.length) return r

  const domains = await resendDomains()
  r.domainsChecked = domains !== null
  const unverified = (domain: string | null) => {
    if (!domain || !domains) return false
    return domains.get(domain.toLowerCase()) !== 'verified'
  }

  // ops.partner_config_incomplete: Mondays (UTC), once a week.
  if (now.getUTCDay() === 1) {
    r.configChecked = true
    const issues: string[] = []
    for (const p of partners) {
      const problems: string[] = []
      if (!((p.contact_email as string | null) ?? '').trim()) problems.push('no contact email')
      if (unverified(p.email_sender_domain as string | null)) problems.push(`sending domain ${p.email_sender_domain} not confirmed by Resend`)
      if (problems.length) issues.push(`${p.name}: ${problems.join(', ')}`)
    }
    r.incomplete = issues.length
    if (issues.length) {
      await raise('ops.partner_config_incomplete', {
        title: `${issues.length} partner${issues.length === 1 ? ' needs' : 's need'} set-up attention`,
        body: issues.slice(0, 8).join('; ') + (issues.length > 8 ? `; and ${issues.length - 8} more.` : '.'),
        actionPath: '/admin/partners',
        severity: 'warning',
      }, `ops.partner_config_incomplete:${dayBucket(now)}`)
    }
  }

  // partner.email_deliverability: per partner with its own sending domain.
  const since = new Date(now.getTime() - 24 * HOUR).toISOString()
  for (const p of partners) {
    const domain = (p.email_sender_domain as string | null)?.trim().toLowerCase()
    if (!domain) continue
    try {
      let payload: { domain: string; issue: 'unverified' | 'rate'; sent?: number; bounceRatePct?: number; complaintRatePct?: number } | null = null
      if (unverified(domain)) {
        payload = { domain, issue: 'unverified' }
      } else {
        const count = async (statuses: string[]) => {
          const { count: c } = await supabaseServer
            .from('notification_deliveries')
            .select('id', { count: 'exact', head: true })
            .eq('channel', 'email')
            .eq('sender_domain', domain)
            .in('status', statuses)
            .gte('created_at', since)
          return c ?? 0
        }
        const [sent, bounced, complained] = await Promise.all([count(SENT), count(['bounced']), count(['complained'])])
        if (sent >= DELIVERABILITY_MIN_SENT) {
          const bouncePct = (bounced / sent) * 100
          const complaintPct = (complained / sent) * 100
          if (bouncePct > BOUNCE_PCT || complaintPct > COMPLAINT_PCT) {
            payload = { domain, issue: 'rate', sent, bounceRatePct: round1(bouncePct), complaintRatePct: Math.round(complaintPct * 100) / 100 }
          }
        }
      }
      if (!payload) continue
      const ids = await partnerOpsRecipients(p.id as string)
      if (!ids.length) continue
      const res = await notify({
        eventKey: 'partner.email_deliverability',
        recipients: ids.map((userId) => ({ userId })),
        partnerId: p.id as string,
        subject: { type: 'partner', id: p.id as string },
        payload,
        // Unverified: once a week is enough. A rate problem: once a day.
        dedupeKey: payload.issue === 'unverified'
          ? `partner.email_deliverability:${p.id}:unverified:${isoWeek(now)}`
          : `partner.email_deliverability:${p.id}:rate:${dayBucket(now)}`,
      })
      if (res.eventId && !res.deduped) r.deliverabilityAlerts++
    } catch (err) {
      soft(`deliverability ${p.id}`)(err)
    }
  }
  return r
}

function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}
