import { supabaseServer } from '@/lib/supabase/server'
import { getAllocationState } from '@/lib/entitlement/ceiling'
import { getPartnerUsage } from '@/lib/partners/usage'
import { notify } from './notify'
import { partnerAdminUserIds } from './context'
import { teamRoleLabel } from './lifecycle'
import { localParts, userTimezones, zonedTime, DIGEST_HOUR } from './time'

// Spec 23 section 7.3, Slice 3: partner operations.
//
// Raised where they happen:     candidate_redeemed, code_exhausted,
//                               code_revoked, payment_received, and an
//                               allocation and seat check after the actions
//                               that move them (activation, token redeem).
// Raised by the hourly sweep:   invite_expiring, tokens_unredeemed,
//                               code_expiring, allocation and seat checks for
//                               every partner (a backstop), and the Monday
//                               08:00 programme summary.
//
// Every call fails soft: a notification problem never stops the business
// action behind it. Thresholds fire once each, by dedupe key, per allocation
// period (allocation) or per commitment size (seats).

const DAY = 86_400_000

const fmtDate = (iso: string, tz = 'Europe/London') =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'long' }).format(new Date(iso))

/** Partner admins who receive partner_operations and partner_digest: the
 *  nominated ones if the partner chose any (section 8.2.4), else all. */
export async function partnerOpsRecipients(partnerId: string): Promise<string[]> {
  const [admins, { data: settings }] = await Promise.all([
    partnerAdminUserIds(partnerId),
    supabaseServer.from('partner_notification_settings').select('ops_recipient_user_ids').eq('partner_id', partnerId).maybeSingle(),
  ])
  const nominated = ((settings?.ops_recipient_user_ids as string[] | null) ?? []).filter((id) => admins.includes(id))
  return nominated.length ? nominated : admins
}

const asRecipients = (ids: string[]) => ids.map((userId) => ({ userId }))

// ── Raised where they happen ─────────────────────────────────

export async function notifyCandidateRedeemed(args: {
  partnerId: string
  candidateUserId: string
  /** Shown if the profile has no name yet. */
  fallbackName?: string | null
  via: 'code' | 'invite'
  /** Unique per redemption: code_redemption id, or token id. */
  refId: string
}): Promise<void> {
  try {
    const [ids, { data: profile }] = await Promise.all([
      partnerOpsRecipients(args.partnerId),
      supabaseServer.from('profiles').select('full_name').eq('id', args.candidateUserId).maybeSingle(),
    ])
    if (!ids.length) return
    const candidateName = ((profile?.full_name as string | null) ?? '').trim() || args.fallbackName?.trim() || 'A new candidate'
    await notify({
      eventKey: 'partner.candidate_redeemed',
      recipients: asRecipients(ids),
      partnerId: args.partnerId,
      subject: { type: args.via === 'code' ? 'sponsor_code_redemption' : 'partner_token', id: args.refId },
      payload: { candidateName, via: args.via },
      dedupeKey: `partner.candidate_redeemed:${args.via}:${args.refId}`,
    })
  } catch (err) {
    console.error('[partnerOps] candidate_redeemed failed', err)
  }
}

export async function notifyCodeExhausted(args: { partnerId: string; codeId: string }): Promise<void> {
  try {
    const { data: code } = await supabaseServer.from('sponsor_codes').select('code, label').eq('id', args.codeId).maybeSingle()
    const ids = await partnerOpsRecipients(args.partnerId)
    if (!code || !ids.length) return
    await notify({
      eventKey: 'partner.code_exhausted',
      recipients: asRecipients(ids),
      partnerId: args.partnerId,
      subject: { type: 'sponsor_code', id: args.codeId },
      payload: { code: code.code as string, label: (code.label as string | null) ?? null },
      dedupeKey: `partner.code_exhausted:${args.codeId}`,
    })
  } catch (err) {
    console.error('[partnerOps] code_exhausted failed', err)
  }
}

/** Confirmation to the admin who revoked, notice to the other admins. All
 *  partner admins, not only nominated ones: it's a record of a team action. */
export async function notifyCodesRevoked(args: {
  partnerId: string
  actorUserId: string
  codeIds: string[]
  /** Batch id or code id: what was revoked, for the dedupe key. */
  refId: string
}): Promise<void> {
  if (!args.codeIds.length) return
  try {
    const [admins, { data: codes }, { data: actor }] = await Promise.all([
      partnerAdminUserIds(args.partnerId),
      supabaseServer.from('sponsor_codes').select('code, label').in('id', args.codeIds.slice(0, 1)),
      supabaseServer.from('profiles').select('full_name').eq('id', args.actorUserId).maybeSingle(),
    ])
    const ids = [...new Set([...admins, args.actorUserId])]
    const first = codes?.[0]
    await notify({
      eventKey: 'partner.code_revoked',
      recipients: asRecipients(ids),
      partnerId: args.partnerId,
      actorUserId: args.actorUserId,
      subject: { type: 'sponsor_code', id: args.refId },
      payload: {
        count: args.codeIds.length,
        code: args.codeIds.length === 1 ? ((first?.code as string | undefined) ?? null) : null,
        label: args.codeIds.length === 1 ? ((first?.label as string | null | undefined) ?? null) : null,
        actorName: ((actor?.full_name as string | null) ?? '').trim() || 'a partner admin',
      },
      dedupeKey: `partner.code_revoked:${args.refId}:${args.codeIds.length}`,
    })
  } catch (err) {
    console.error('[partnerOps] code_revoked failed', err)
  }
}

export async function notifyPaymentReceived(args: {
  partnerId: string
  candidateUserId: string
  packLabel: string
  amount: string | null
  checkoutSessionId: string
}): Promise<void> {
  try {
    const [ids, { data: profile }] = await Promise.all([
      partnerOpsRecipients(args.partnerId),
      supabaseServer.from('profiles').select('full_name').eq('id', args.candidateUserId).maybeSingle(),
    ])
    if (!ids.length) return
    await notify({
      eventKey: 'partner.payment_received',
      recipients: asRecipients(ids),
      partnerId: args.partnerId,
      subject: { type: 'stripe_checkout_session', id: args.checkoutSessionId },
      payload: {
        candidateName: ((profile?.full_name as string | null) ?? '').trim() || 'A candidate',
        packLabel: args.packLabel,
        amount: args.amount,
      },
      dedupeKey: `partner.payment_received:${args.checkoutSessionId}`,
    })
  } catch (err) {
    console.error('[partnerOps] payment_received failed', err)
  }
}

// ── Allocation and seats ─────────────────────────────────────

/** Fires allocation_low at each configured threshold (default 20% and 10%
 *  of committed credits left) and allocation_exhausted once the committed
 *  credits are used, once each per allocation period. */
export async function checkPartnerAllocation(partnerId: string): Promise<void> {
  try {
    const now = new Date().toISOString()
    const [{ data: alloc }, { data: settings }] = await Promise.all([
      supabaseServer.from('partner_allocations').select('id').eq('partner_id', partnerId).lte('period_start', now).gte('period_end', now).maybeSingle(),
      supabaseServer.from('partner_notification_settings').select('allocation_thresholds').eq('partner_id', partnerId).maybeSingle(),
    ])
    if (!alloc) return
    const state = await getAllocationState(partnerId)
    if (state.committed <= 0) return

    const left = Math.max(0, state.committed - state.consumed)
    const leftPct = (left / state.committed) * 100
    const ids = await partnerOpsRecipients(partnerId)
    if (!ids.length) return

    if (left === 0) {
      await notify({
        eventKey: 'partner.allocation_exhausted',
        recipients: asRecipients(ids),
        partnerId,
        subject: { type: 'partner_allocation', id: alloc.id as string },
        payload: { committed: state.committed, bufferLeft: Math.max(0, state.hardCeiling - state.consumed) },
        dedupeKey: `partner.allocation_exhausted:${alloc.id}`,
      })
      return
    }

    const thresholds = ((settings?.allocation_thresholds as number[] | null) ?? [20, 10])
      .filter((t) => Number.isFinite(t) && t > 0 && t < 100)
    // Lowest threshold crossed only: dropping from 25% to 8% sends one alert.
    const crossed = thresholds.filter((t) => leftPct < t).sort((a, b) => a - b)[0]
    if (crossed === undefined) return
    await notify({
      eventKey: 'partner.allocation_low',
      recipients: asRecipients(ids),
      partnerId,
      subject: { type: 'partner_allocation', id: alloc.id as string },
      payload: { remaining: left, committed: state.committed, thresholdPct: crossed },
      dedupeKey: `partner.allocation_low:${alloc.id}:${crossed}`,
    })
  } catch (err) {
    console.error('[partnerOps] allocation check failed', partnerId, err)
  }
}

/** seat_commitment_threshold at 80% and 100% of volume_commitment_seats,
 *  once each per commitment size. */
export async function checkPartnerSeats(partnerId: string): Promise<void> {
  try {
    const usage = await getPartnerUsage(partnerId)
    const committed = usage.seatsCommitted
    if (!committed || committed <= 0) return
    const pct = usage.seatsConsumed >= committed ? 100 : usage.seatsConsumed >= committed * 0.8 ? 80 : null
    if (!pct) return
    const ids = await partnerOpsRecipients(partnerId)
    if (!ids.length) return
    await notify({
      eventKey: 'partner.seat_commitment_threshold',
      recipients: asRecipients(ids),
      partnerId,
      subject: { type: 'partner', id: partnerId },
      payload: { consumed: usage.seatsConsumed, committed, pct },
      dedupeKey: `partner.seat_commitment_threshold:${partnerId}:${committed}:${pct}`,
    })
  } catch (err) {
    console.error('[partnerOps] seat check failed', partnerId, err)
  }
}

// ── Hourly sweep ─────────────────────────────────────────────

export type PartnerSweepResult = {
  invitesExpiring: number
  tokenBatches: number
  codesExpiring: number
  partnersChecked: number
  weeklySummaries: number
  errors: number
}

export async function runPartnerSweep(now = new Date()): Promise<PartnerSweepResult> {
  const r: PartnerSweepResult = { invitesExpiring: 0, tokenBatches: 0, codesExpiring: 0, partnersChecked: 0, weeklySummaries: 0, errors: 0 }
  const nowIso = now.toISOString()
  const in48h = new Date(now.getTime() + 2 * DAY).toISOString()
  const in7d = new Date(now.getTime() + 7 * DAY).toISOString()
  const recipientsCache = new Map<string, Promise<string[]>>()
  const recipientsFor = (partnerId: string) => {
    if (!recipientsCache.has(partnerId)) recipientsCache.set(partnerId, partnerOpsRecipients(partnerId))
    return recipientsCache.get(partnerId)!
  }
  const step = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (err) {
      r.errors++
      console.error('[partnerOps] sweep step failed', err)
    }
  }

  // partner.invite_expiring: pending team invites, expiring within 48 hours.
  await step(async () => {
    const { data } = await supabaseServer
      .from('partner_invites')
      .select('id, partner_id, invited_email, role, expires_at')
      .eq('status', 'pending')
      .gt('expires_at', nowIso)
      .lte('expires_at', in48h)
      .limit(500)
    for (const inv of data ?? []) {
      const ids = await recipientsFor(inv.partner_id as string)
      if (!ids.length) continue
      const res = await notify({
        eventKey: 'partner.invite_expiring',
        recipients: asRecipients(ids),
        partnerId: inv.partner_id as string,
        subject: { type: 'partner_invite', id: inv.id as string },
        payload: { invitedEmail: inv.invited_email as string, roleLabel: teamRoleLabel(inv.role as string), expiresOn: fmtDate(inv.expires_at as string) },
        dedupeKey: `partner.invite_expiring:${inv.id}:${inv.expires_at}`,
        dispatch: 'none',
      })
      if (res.eventId && !res.deduped) r.invitesExpiring++
    }
  })

  // partner.tokens_unredeemed: unredeemed candidate links expiring within
  // 48 hours, one notice per partner per expiry day.
  await step(async () => {
    const { data } = await supabaseServer
      .from('partner_tokens')
      .select('partner_id, expires_at')
      .is('redeemed_at', null)
      .is('revoked_at', null)
      .gt('expires_at', nowIso)
      .lte('expires_at', in48h)
      .limit(5000)
    const batches = new Map<string, { partnerId: string; day: string; count: number; first: string }>()
    for (const t of data ?? []) {
      const day = (t.expires_at as string).slice(0, 10)
      const k = `${t.partner_id}|${day}`
      const b = batches.get(k) ?? { partnerId: t.partner_id as string, day, count: 0, first: t.expires_at as string }
      b.count++
      if ((t.expires_at as string) < b.first) b.first = t.expires_at as string
      batches.set(k, b)
    }
    for (const b of batches.values()) {
      const ids = await recipientsFor(b.partnerId)
      if (!ids.length) continue
      const res = await notify({
        eventKey: 'partner.tokens_unredeemed',
        recipients: asRecipients(ids),
        partnerId: b.partnerId,
        subject: { type: 'partner', id: b.partnerId },
        payload: { count: b.count, expiresOn: fmtDate(b.first) },
        dedupeKey: `partner.tokens_unredeemed:${b.partnerId}:${b.day}`,
        dispatch: 'none',
      })
      if (res.eventId && !res.deduped) r.tokenBatches++
    }
  })

  // partner.code_expiring: active codes within 7 days of expiry, redemptions left.
  await step(async () => {
    const { data } = await supabaseServer
      .from('sponsor_codes')
      .select('id, partner_id, code, label, expires_at, max_redemptions, redemptions_used')
      .is('revoked_at', null)
      .gt('expires_at', nowIso)
      .lte('expires_at', in7d)
      .limit(2000)
    for (const c of data ?? []) {
      const left = (c.max_redemptions as number) - (c.redemptions_used as number)
      if (left <= 0) continue
      const ids = await recipientsFor(c.partner_id as string)
      if (!ids.length) continue
      const res = await notify({
        eventKey: 'partner.code_expiring',
        recipients: asRecipients(ids),
        partnerId: c.partner_id as string,
        subject: { type: 'sponsor_code', id: c.id as string },
        payload: { code: c.code as string, label: (c.label as string | null) ?? null, expiresOn: fmtDate(c.expires_at as string), redemptionsLeft: left },
        dedupeKey: `partner.code_expiring:${c.id}:${c.expires_at}`,
        dispatch: 'none',
      })
      if (res.eventId && !res.deduped) r.codesExpiring++
    }
  })

  // Allocation and seats, every approved partner (backstop for the inline checks).
  const { data: partners } = await supabaseServer.from('partners').select('id, name').eq('status', 'approved')
  for (const p of partners ?? []) {
    r.partnersChecked++
    await step(() => checkPartnerAllocation(p.id as string))
    await step(() => checkPartnerSeats(p.id as string))
  }

  // partner_digest.weekly: Monday 08:00 in each admin's own timezone.
  await step(async () => {
    for (const p of partners ?? []) {
      const ids = await recipientsFor(p.id as string)
      if (!ids.length) continue
      const zones = await userTimezones(ids)
      const due = ids.filter((id) => {
        const l = localParts(now, zones.get(id) ?? 'Europe/London')
        return l.weekday === 1 && l.hour === DIGEST_HOUR
      })
      if (!due.length) continue
      const stats = await weeklyStats(p.id as string, now)
      for (const userId of due) {
        const tz = zones.get(userId) ?? 'Europe/London'
        const l = localParts(now, tz)
        const monday = zonedTime(l.year, l.month, l.day, 0, tz).toISOString().slice(0, 10)
        const res = await notify({
          eventKey: 'partner_digest.weekly',
          recipients: [{ userId }],
          partnerId: p.id as string,
          subject: { type: 'partner', id: p.id as string },
          payload: { partnerName: p.name as string, periodLabel: 'over the past seven days', ...stats },
          dedupeKey: `partner_digest.weekly:${p.id}:${userId}:${monday}`,
          dispatch: 'none',
        })
        if (res.eventId && !res.deduped) r.weeklySummaries++
      }
    }
  })

  return r
}

async function weeklyStats(partnerId: string, now: Date) {
  const since = new Date(now.getTime() - 7 * DAY).toISOString()
  const in7d = new Date(now.getTime() + 7 * DAY).toISOString()
  const nowIso = now.toISOString()

  const [codes, tokens, candidates, creds] = await Promise.all([
    supabaseServer.from('sponsor_codes').select('id, expires_at, revoked_at, max_redemptions, redemptions_used').eq('partner_id', partnerId),
    supabaseServer.from('partner_tokens').select('id', { count: 'exact', head: true }).eq('partner_id', partnerId).gte('redeemed_at', since),
    supabaseServer.from('portfolio_profiles').select('user_id').eq('provisioned_by_partner', partnerId),
    supabaseServer.from('credential_issuances').select('id', { count: 'exact', head: true }).eq('partner_id', partnerId).gte('issued_at', since),
  ])

  const codeIds = (codes.data ?? []).map((c) => c.id as string)
  let codeRedemptions = 0
  for (let i = 0; i < codeIds.length; i += 200) {
    const { count } = await supabaseServer
      .from('code_redemptions')
      .select('id', { count: 'exact', head: true })
      .in('code_id', codeIds.slice(i, i + 200))
      .gte('created_at', since)
    codeRedemptions += count ?? 0
  }

  const userIds = (candidates.data ?? []).map((c) => c.user_id as string)
  let completions = 0
  for (let i = 0; i < userIds.length; i += 200) {
    const { count } = await supabaseServer
      .from('simulation_sessions')
      .select('id', { count: 'exact', head: true })
      .in('user_id', userIds.slice(i, i + 200))
      .gte('submitted_at', since)
    completions += count ?? 0
  }

  let creditsLeft: number | null = null
  try {
    const a = await getAllocationState(partnerId)
    creditsLeft = Math.max(0, a.committed - a.consumed)
  } catch {
    creditsLeft = null // no active allocation
  }

  const codesExpiring = (codes.data ?? []).filter(
    (c) => !c.revoked_at && (c.expires_at as string) > nowIso && (c.expires_at as string) <= in7d
      && (c.max_redemptions as number) > (c.redemptions_used as number),
  ).length

  return {
    redemptions: codeRedemptions + (tokens.count ?? 0),
    completions,
    credentials: creds.count ?? 0,
    creditsLeft,
    codesExpiring,
  }
}
