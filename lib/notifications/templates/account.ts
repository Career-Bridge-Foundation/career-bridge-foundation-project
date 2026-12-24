import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx } from './types'

// account.invited, partner.invited, mentoring.added
// (moved from lib/email/templates/invitation.ts and mentor-added.ts).

export type InvitationPayload = {
  inviteUrl: string
  expiresInDays?: number
  /** e.g. "Partner Admin", "Mentor". Omitted for candidate invitations. */
  roleLabel?: string
  /** Overrides the brand name in the copy (e.g. a partner invite sent
   *  before the partner row has its branding). */
  partnerName?: string
}

export function invitationEmail(p: InvitationPayload, { brand }: EmailCtx): EmailRender {
  const name = p.partnerName?.trim() || brand.name
  const heading = p.roleLabel
    ? `You've been invited to join ${name} as a ${p.roleLabel}`
    : `You've been invited to ${name}`
  const subject = p.roleLabel ? `You're invited to ${name} as a ${p.roleLabel}` : `You're invited to ${name}`

  return {
    kind: 'layout',
    reason: `You received this because someone at ${name} invited this email address. If you weren't expecting it, you can ignore this email.`,
    content: {
      subject,
      preheader: 'Set up your account and get started.',
      heading,
      blocks: [
        { kind: 'p', text: 'Click below to set up your account and get started.' },
        { kind: 'link', label: 'Or paste this link into your browser:', url: p.inviteUrl },
        ...(p.expiresInDays
          ? [{ kind: 'note' as const, text: `This invitation expires in ${p.expiresInDays} days.` }]
          : []),
      ],
      cta: { label: 'Accept invitation', url: p.inviteUrl },
    },
  }
}

export type MentorAddedPayload = {
  /** Absolute URL of the mentor console. */
  consoleUrl: string
}

export function mentorAddedEmail(p: MentorAddedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: `You received this because ${brand.name} added you as a mentor. This is a service message about your account.`,
    content: {
      subject: `You've been added as a mentor for ${brand.name}`,
      preheader: 'See the candidates and disciplines assigned to you.',
      heading: `You've been added as a mentor for ${brand.name}`,
      blocks: [
        {
          kind: 'p',
          text: `${brand.name} has added you as a mentor. Open your mentor console to see the candidates and disciplines assigned to you.`,
        },
        { kind: 'link', label: 'Or paste this link into your browser:', url: absoluteUrl(brand.appUrl, p.consoleUrl) },
      ],
      cta: { label: 'Go to your mentor console', url: absoluteUrl(brand.appUrl, p.consoleUrl) },
    },
  }
}

export function mentorAddedInApp(_p: MentorAddedPayload, { brandName }: InAppCtx): InAppContent {
  return {
    title: `You've been added as a mentor for ${brandName}`,
    body: 'See the candidates and disciplines assigned to you.',
    actionUrl: '/mentor',
  }
}
