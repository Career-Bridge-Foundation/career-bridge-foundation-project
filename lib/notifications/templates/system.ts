import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx } from './types'

// Spec 23 sections 7.1 to 7.4, Slice 4: suspension notices and the content
// workflow. UK English, no em dashes. Suspension copy states what changed
// and who to contact, and makes no promise about what happens next.

// ── access.account_suspended / account_restored ──────────────

export type AccountAccessPayload = {
  /** Who did it: the platform, or the person's programme being suspended. */
  via: 'platform' | 'partner'
  /** Programme name when via = partner. */
  partnerName?: string | null
  supportEmail: string
}

export function accountSuspendedEmail(p: AccountAccessPayload, { brand }: EmailCtx): EmailRender {
  const why = p.via === 'partner' && p.partnerName
    ? `${p.partnerName}'s access to ${brand.name} has been suspended, so accounts linked to it can't sign in for now.`
    : `Your ${brand.name} account has been suspended, so you can't sign in for now.`
  return {
    kind: 'layout',
    reason: 'This is a service message about your account access. It cannot be switched off.',
    content: {
      subject: `Your ${brand.name} account has been suspended`,
      preheader: 'You can’t sign in for now.',
      heading: 'Your account has been suspended',
      blocks: [
        { kind: 'p', text: why },
        { kind: 'p', text: `If you have questions, or think this is a mistake, contact ${p.supportEmail}.` },
      ],
    },
  }
}

export function accountRestoredInApp(): InAppContent {
  return { title: 'Your account access has been restored', body: 'You can use your account as normal again.' }
}

export function accountRestoredEmail(p: AccountAccessPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: 'This is a service message about your account access. It cannot be switched off.',
    content: {
      subject: `Your ${brand.name} account has been restored`,
      preheader: 'You can sign in again.',
      heading: 'Your account has been restored',
      blocks: [
        { kind: 'p', text: p.via === 'partner' && p.partnerName
          ? `${p.partnerName}'s access to ${brand.name} has been restored, so you can sign in again.`
          : `Your ${brand.name} account has been restored, so you can sign in again.` },
      ],
      cta: { label: 'Sign in', url: absoluteUrl(brand.appUrl, '/auth/login') },
    },
  }
}

// ── partner.suspended / partner.restored ─────────────────────

export type PartnerAccessPayload = { partnerName: string; supportEmail: string }

export function partnerSuspendedEmail(p: PartnerAccessPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: `You received this because you are a contact for ${p.partnerName} on ${brand.name}. It is a service message and cannot be switched off.`,
    content: {
      subject: `${p.partnerName}'s ${brand.name} access has been suspended`,
      preheader: 'Your team can’t sign in to the partner console for now.',
      heading: `${p.partnerName}'s access has been suspended`,
      blocks: [
        { kind: 'p', text: `${brand.name} has suspended ${p.partnerName}'s programme. While it is suspended, your admins and mentors can't sign in, your API keys stop working, your branding no longer shows on candidate pages, and pending invites have been cancelled.` },
        { kind: 'p', text: `To talk about this, contact ${p.supportEmail}.` },
      ],
    },
  }
}

export function partnerRestoredInApp(p: PartnerAccessPayload): InAppContent {
  return { title: `${p.partnerName}'s access has been restored`, body: 'Your team can sign in again. Invites cancelled during the suspension need to be sent again.', actionUrl: '/partner/team' }
}

export function partnerRestoredEmail(p: PartnerAccessPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: `You received this because you are a contact for ${p.partnerName} on ${brand.name}. It is a service message and cannot be switched off.`,
    content: {
      subject: `${p.partnerName}'s ${brand.name} access has been restored`,
      preheader: 'Your team can sign in again.',
      heading: `${p.partnerName}'s access has been restored`,
      blocks: [
        { kind: 'p', text: `${p.partnerName}'s programme is active again. Your admins and mentors can sign in again, your API keys work, and your branding shows on candidate pages again.` },
        { kind: 'p', text: 'Invites that were pending when the programme was suspended were cancelled, so send them again if they are still needed.' },
      ],
      cta: { label: 'Open the partner console', url: absoluteUrl(brand.appUrl, '/partner') },
    },
  }
}

// ── ops.suspension_actions (in-app, admins) ──────────────────

export type SuspensionActionPayload = {
  action: 'suspended' | 'restored'
  target: 'user' | 'partner'
  name: string
  actorName: string
  /** Partner suspension: staff accounts banned or unbanned. */
  affectedUsers?: number
}

export function suspensionActionInApp(p: SuspensionActionPayload): InAppContent {
  const what = p.target === 'partner' ? `Partner ${p.name}` : p.name
  const extra = p.target === 'partner' && typeof p.affectedUsers === 'number'
    ? ` ${p.affectedUsers} staff account${p.affectedUsers === 1 ? '' : 's'} ${p.action === 'suspended' ? 'blocked' : 'unblocked'}.`
    : ''
  return {
    title: `${what} was ${p.action}`,
    body: `By ${p.actorName}.${extra}`,
    actionUrl: p.target === 'partner' ? '/admin/partners' : '/admin/users',
  }
}

// ── content.* (simulation review workflow) ───────────────────

export type ContentPayload = {
  simulationTitle: string
  slug: string
  actorName: string
  /** Reject or certification-reject note, shown to the content developer. */
  note?: string | null
}

const adminSimPath = (slug: string) => `/admin/simulations/${slug}`
const reviewerSimPath = (slug: string) => `/reviewer/simulations/${slug}`

type ContentCopy = { title: (p: ContentPayload) => string; body: (p: ContentPayload) => string; path: (p: ContentPayload) => string }

const CONTENT: Record<
  'submitted_for_review' | 'approved' | 'rejected' | 'unpublished' | 'certified' | 'cert_rejected',
  ContentCopy
> = {
  submitted_for_review: {
    title: (p) => `${p.simulationTitle} is ready for review`,
    body: (p) => `Submitted by ${p.actorName}.`,
    path: (p) => reviewerSimPath(p.slug),
  },
  approved: {
    title: (p) => `${p.simulationTitle} was approved and published`,
    body: (p) => `Approved by ${p.actorName}. Candidates can now see it.`,
    path: (p) => adminSimPath(p.slug),
  },
  rejected: {
    title: (p) => `${p.simulationTitle} was sent back to draft`,
    body: (p) => (p.note ? `${p.actorName}: "${p.note}"` : `By ${p.actorName}. Check the review comments before resubmitting.`),
    path: (p) => adminSimPath(p.slug),
  },
  unpublished: {
    title: (p) => `${p.simulationTitle} was unpublished`,
    body: (p) => `By ${p.actorName}. It is back in draft and hidden from candidates.`,
    path: (p) => adminSimPath(p.slug),
  },
  certified: {
    title: (p) => `${p.simulationTitle} was certified`,
    body: (p) => (p.note ? `By ${p.actorName}: "${p.note}"` : `By ${p.actorName}.`),
    path: (p) => adminSimPath(p.slug),
  },
  cert_rejected: {
    title: (p) => `${p.simulationTitle} was not certified`,
    body: (p) => (p.note ? `${p.actorName}: "${p.note}"` : `By ${p.actorName}. Check the review notes.`),
    path: (p) => adminSimPath(p.slug),
  },
}

export type ContentEventName = keyof typeof CONTENT

export function contentInApp(name: ContentEventName) {
  return (p: ContentPayload): InAppContent => {
    const c = CONTENT[name]
    return { title: c.title(p), body: c.body(p), actionUrl: c.path(p) }
  }
}

export function contentEmail(name: ContentEventName) {
  return (p: ContentPayload, { brand }: EmailCtx): EmailRender => {
    const c = CONTENT[name]
    return {
      kind: 'layout',
      reason: `You received this because you work on simulation content in ${brand.name}. You can change review work emails in your notification settings.`,
      content: {
        subject: c.title(p),
        preheader: c.body(p),
        heading: c.title(p),
        blocks: [{ kind: 'p', text: c.body(p) }],
        cta: { label: 'Open the simulation', url: absoluteUrl(brand.appUrl, c.path(p)) },
      },
    }
  }
}

// ── content.comment_added (in-app, collapsed) ────────────────

export type ContentCommentPayload = { simulationTitle: string; slug: string; reviewerName: string; forReviewer: boolean }

export function contentCommentInApp(p: ContentCommentPayload, { count }: InAppCtx): InAppContent {
  const path = p.forReviewer ? reviewerSimPath(p.slug) : adminSimPath(p.slug)
  if (count > 1) return { title: `${count} new review comments on ${p.simulationTitle}`, actionUrl: path }
  return { title: `${p.reviewerName} commented on ${p.simulationTitle}`, actionUrl: path }
}
