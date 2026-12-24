import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx } from './types'

// Spec 23 section 7.3, Slice 3: partner operations and the weekly programme
// summary. Recipients are partner admins (nominated ones, if the partner
// chose, section 8.2.4). UK English, no em dashes.

const OPS_REASON = 'You received this because you are a partner admin. You can change programme operations emails in your notification settings.'
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// ── partner.invite_expiring (in-app) ─────────────────────────

export type InviteExpiringPayload = { invitedEmail: string; roleLabel: string; expiresOn: string }

export function inviteExpiringInApp(p: InviteExpiringPayload, { count }: InAppCtx): InAppContent {
  if (count > 1) return { title: `${count} team invites expire soon`, body: 'Resend any that still need access.', actionUrl: '/partner/team', severity: 'warning' }
  return {
    title: `The invite for ${p.invitedEmail} expires soon`,
    body: `This ${p.roleLabel.toLowerCase()} invite expires on ${p.expiresOn}. Resend it if they still need access.`,
    actionUrl: '/partner/team',
    severity: 'warning',
  }
}

// ── partner.tokens_unredeemed ────────────────────────────────

export type TokensUnredeemedPayload = { count: number; expiresOn: string }

export function tokensUnredeemedInApp(p: TokensUnredeemedPayload): InAppContent {
  return {
    title: `${plural(p.count, 'candidate invite link')} expire${p.count === 1 ? 's' : ''} unused on ${p.expiresOn}`,
    body: p.count === 1
      ? 'That candidate hasn’t signed up yet. Send them a reminder or issue a new link.'
      : 'Those candidates haven’t signed up yet. Send them a reminder or issue new links.',
    actionUrl: '/partner',
    severity: 'warning',
  }
}

export function tokensUnredeemedEmail(p: TokensUnredeemedPayload, { brand }: EmailCtx): EmailRender {
  const title = `${plural(p.count, 'candidate invite link')} expire${p.count === 1 ? 's' : ''} unused on ${p.expiresOn}`
  return {
    kind: 'layout',
    reason: OPS_REASON,
    content: {
      subject: title,
      preheader: p.count === 1 ? 'That candidate hasn’t signed up yet.' : 'Those candidates haven’t signed up yet.',
      heading: title,
      blocks: [
        { kind: 'p', text: `${plural(p.count, 'candidate')} you invited ${p.count === 1 ? 'hasn’t' : 'haven’t'} used ${p.count === 1 ? 'their link' : 'their links'} yet. Once a link expires it can’t be used, so you may want to remind them or issue a new one.` },
      ],
      cta: { label: 'Open your console', url: absoluteUrl(brand.appUrl, '/partner') },
    },
  }
}

// ── partner.candidate_redeemed (in-app collapsed, email to digest) ──

export type CandidateRedeemedPayload = { candidateName: string; via: 'code' | 'invite' }

export function candidateRedeemedInApp(p: CandidateRedeemedPayload, { count }: InAppCtx): InAppContent {
  if (count > 1) return { title: `${count} candidates have joined your programme`, body: 'See them in Candidates.', actionUrl: '/partner/candidates' }
  return {
    title: `${p.candidateName} has joined your programme`,
    body: p.via === 'code' ? 'They redeemed a sponsor code.' : 'They used their invite link.',
    actionUrl: '/partner/candidates',
  }
}

export function candidateRedeemedEmail(p: CandidateRedeemedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: OPS_REASON,
    content: {
      subject: `${p.candidateName} has joined your programme`,
      preheader: p.via === 'code' ? 'They redeemed a sponsor code.' : 'They used their invite link.',
      heading: `${p.candidateName} has joined your programme`,
      blocks: [{ kind: 'p', text: p.via === 'code' ? `${p.candidateName} redeemed one of your sponsor codes.` : `${p.candidateName} used their invite link and can now start simulations.` }],
      cta: { label: 'See your candidates', url: absoluteUrl(brand.appUrl, '/partner/candidates') },
    },
  }
}

// ── partner.allocation_low / allocation_exhausted (Evidentize sender) ──

export type AllocationLowPayload = { remaining: number; committed: number; thresholdPct: number }

export function allocationLowInApp(p: AllocationLowPayload): InAppContent {
  return {
    title: `Your programme has ${plural(p.remaining, 'credit')} left`,
    body: `That is below ${p.thresholdPct}% of the ${p.committed} credits committed for this period.`,
    actionUrl: '/partner/usage',
    severity: 'warning',
  }
}

export function allocationLowEmail(p: AllocationLowPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: OPS_REASON,
    content: {
      subject: `Your programme has ${plural(p.remaining, 'credit')} left`,
      preheader: `Below ${p.thresholdPct}% of this period's allocation.`,
      heading: `Your programme has ${plural(p.remaining, 'credit')} left`,
      blocks: [
        { kind: 'p', text: `Your candidates have used ${p.committed - p.remaining} of the ${p.committed} credits committed for this period, leaving ${p.remaining}.` },
        { kind: 'p', text: 'If you expect more candidates this period, contact your Evidentize account contact about adding credits.' },
      ],
      cta: { label: 'See your usage', url: absoluteUrl(brand.appUrl, '/partner/usage') },
    },
  }
}

export type AllocationExhaustedPayload = { committed: number; bufferLeft: number }

export function allocationExhaustedInApp(p: AllocationExhaustedPayload): InAppContent {
  return {
    title: 'Your programme has used its committed credits',
    body: p.bufferLeft > 0
      ? `Candidates can still start ${plural(p.bufferLeft, 'simulation')} from your buffer.`
      : 'Candidates can’t start sponsored simulations until credits are added.',
    actionUrl: '/partner/usage',
    severity: 'critical',
  }
}

export function allocationExhaustedEmail(p: AllocationExhaustedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: OPS_REASON,
    content: {
      subject: 'Your programme has used its committed credits',
      preheader: p.bufferLeft > 0 ? `${plural(p.bufferLeft, 'credit')} of buffer left.` : 'No sponsored credits left.',
      heading: 'Your programme has used its committed credits',
      blocks: [
        { kind: 'p', text: `Your candidates have used all ${p.committed} credits committed for this period.` },
        p.bufferLeft > 0
          ? { kind: 'p', text: `They can still start ${plural(p.bufferLeft, 'simulation')} from your buffer. After that, sponsored simulations stop until credits are added.` }
          : { kind: 'p', text: 'Your buffer is used too, so candidates can’t start sponsored simulations until credits are added.' },
        { kind: 'p', text: 'Contact your Evidentize account contact to add credits.' },
      ],
      cta: { label: 'See your usage', url: absoluteUrl(brand.appUrl, '/partner/usage') },
    },
  }
}

// ── partner.seat_commitment_threshold (Evidentize sender) ────

export type SeatThresholdPayload = { consumed: number; committed: number; pct: 80 | 100 }

export function seatThresholdInApp(p: SeatThresholdPayload): InAppContent {
  return {
    title: p.pct === 100 ? 'Your programme has filled its committed seats' : `Your programme has used ${p.pct}% of its committed seats`,
    body: `${p.consumed} of ${p.committed} seats are in use.`,
    actionUrl: '/partner/usage',
    severity: p.pct === 100 ? 'warning' : 'info',
  }
}

export function seatThresholdEmail(p: SeatThresholdPayload, { brand }: EmailCtx): EmailRender {
  const c = seatThresholdInApp(p)
  return {
    kind: 'layout',
    reason: OPS_REASON,
    content: {
      subject: c.title,
      preheader: c.body ?? '',
      heading: c.title,
      blocks: [
        { kind: 'p', text: `${p.consumed} of the ${p.committed} seats in your commitment are now in use. Each candidate with access counts as one seat.` },
        ...(p.pct === 100 ? [{ kind: 'p' as const, text: 'Contact your Evidentize account contact if you would like to review your commitment.' }] : []),
      ],
      cta: { label: 'See your usage', url: absoluteUrl(brand.appUrl, '/partner/usage') },
    },
  }
}

// ── partner.code_exhausted / code_expiring / code_revoked ────

export type CodePayload = { code: string; label?: string | null }
const codeName = (p: CodePayload) => (p.label ? `${p.code} (${p.label})` : p.code)

export function codeExhaustedInApp(p: CodePayload): InAppContent {
  return { title: `Code ${codeName(p)} is fully redeemed`, body: 'Create a new code if more candidates need to join.', actionUrl: '/partner/codes' }
}

export type CodeExpiringPayload = CodePayload & { expiresOn: string; redemptionsLeft: number }

export function codeExpiringInApp(p: CodeExpiringPayload, { count }: InAppCtx): InAppContent {
  if (count > 1) return { title: `${count} sponsor codes expire within a week`, body: 'Unused redemptions are lost when a code expires.', actionUrl: '/partner/codes', severity: 'warning' }
  return {
    title: `Code ${codeName(p)} expires on ${p.expiresOn}`,
    body: `${plural(p.redemptionsLeft, 'redemption')} left. Unused redemptions are lost when it expires.`,
    actionUrl: '/partner/codes',
    severity: 'warning',
  }
}

export function codeExpiringEmail(p: CodeExpiringPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: OPS_REASON,
    content: {
      subject: `Code ${codeName(p)} expires on ${p.expiresOn}`,
      preheader: `${plural(p.redemptionsLeft, 'redemption')} left.`,
      heading: `Code ${codeName(p)} expires on ${p.expiresOn}`,
      blocks: [
        { kind: 'p', text: `This code still has ${plural(p.redemptionsLeft, 'redemption')} left. Unused redemptions are lost when it expires, and the credits they held go back to your allocation.` },
      ],
      cta: { label: 'Manage your codes', url: absoluteUrl(brand.appUrl, '/partner/codes') },
    },
  }
}

export type CodeRevokedPayload = { count: number; code?: string | null; label?: string | null; actorName: string }

export function codeRevokedInApp(p: CodeRevokedPayload): InAppContent {
  const what = p.count === 1 && p.code ? `Code ${codeName({ code: p.code, label: p.label })} was revoked` : `${plural(p.count, 'sponsor code')} ${p.count === 1 ? 'was' : 'were'} revoked`
  return { title: what, body: `Revoked by ${p.actorName}. ${p.count === 1 ? 'It' : 'They'} can no longer be redeemed.`, actionUrl: '/partner/codes' }
}

// ── partner.payment_received (digest) ────────────────────────

export type PaymentReceivedPayload = { candidateName: string; packLabel: string; amount?: string | null }

export function paymentReceivedEmail(p: PaymentReceivedPayload, { brand }: EmailCtx): EmailRender {
  const paid = p.amount ? ` (${p.amount})` : ''
  return {
    kind: 'layout',
    reason: OPS_REASON,
    content: {
      subject: `${p.candidateName} bought ${p.packLabel}`,
      preheader: `A payment was received through your Stripe account${paid}.`,
      heading: `${p.candidateName} bought ${p.packLabel}`,
      blocks: [{ kind: 'p', text: `${p.candidateName} bought ${p.packLabel}${paid}. The payment went to your Stripe account.` }],
      cta: { label: 'Open your console', url: absoluteUrl(brand.appUrl, '/partner') },
    },
  }
}

// ── partner_digest.weekly (Evidentize sender) ────────────────

export type PartnerWeeklyPayload = {
  partnerName: string
  periodLabel: string
  redemptions: number
  completions: number
  credentials: number
  /** null = no active allocation. */
  creditsLeft: number | null
  codesExpiring: number
}

export function partnerWeeklyEmail(p: PartnerWeeklyPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: 'You received this because you are a partner admin. You can switch off the weekly programme summary in your notification settings.',
    content: {
      subject: `${p.partnerName}: your week on Evidentize`,
      preheader: `${plural(p.redemptions, 'candidate')} joined and ${plural(p.completions, 'simulation')} completed.`,
      heading: 'Your programme this week',
      blocks: [
        { kind: 'p', text: `Here is how ${p.partnerName} did ${p.periodLabel}.` },
        {
          kind: 'details',
          rows: [
            { label: 'Candidates joined', value: String(p.redemptions) },
            { label: 'Simulations completed', value: String(p.completions) },
            { label: 'Credentials issued', value: String(p.credentials) },
            ...(p.creditsLeft !== null ? [{ label: 'Credits left this period', value: String(p.creditsLeft) }] : []),
            { label: 'Codes expiring next week', value: String(p.codesExpiring) },
          ],
        },
      ],
      cta: { label: 'Open your console', url: absoluteUrl(brand.appUrl, '/partner/analytics') },
    },
  }
}
