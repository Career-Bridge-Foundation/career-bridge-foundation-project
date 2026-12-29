import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx } from './types'

// Spec 23 sections 7.3 to 7.5, Slice 4: platform ops alerts, the partner
// alerts that go with them, and the waitlist confirmation. Ops alerts are
// in-app to admins and email to the ops address (decision D5). UK English,
// no em dashes.

// ── Generic ops alert ────────────────────────────────────────
// ops.evaluation_failures, ops.certifier_failures, ops.stripe_webhook_failures,
// ops.vapi_failures, ops.partner_created, ops.partner_config_incomplete.
// The raiser (lib/notifications/opsAlerts.ts) writes the words; the template
// only lays them out, so every alert reads the same way.

export type OpsAlertPayload = {
  title: string
  body: string
  rows?: { label: string; value: string }[]
  /** Admin console path, e.g. "/admin/partners". */
  actionPath?: string | null
  actionLabel?: string | null
  severity?: 'info' | 'warning' | 'critical'
}

export function opsAlertInApp(p: OpsAlertPayload): InAppContent {
  return { title: p.title, body: p.body, actionUrl: p.actionPath ?? undefined, severity: p.severity ?? 'warning' }
}

export function opsAlertEmail(p: OpsAlertPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: 'You received this because this address is the Evidentize operations alert address.',
    content: {
      subject: `[Evidentize ops] ${p.title}`,
      preheader: p.body,
      heading: p.title,
      blocks: [
        { kind: 'p', text: p.body },
        ...(p.rows?.length ? [{ kind: 'details' as const, rows: p.rows }] : []),
      ],
      ...(p.actionPath
        ? { cta: { label: p.actionLabel ?? 'Open the admin console', url: absoluteUrl(brand.neutralAppUrl, p.actionPath) } }
        : {}),
    },
  }
}

// ── ops.waitlist_signup (in-app, collapsed per day) ──────────

export type WaitlistSignupPayload = { discipline: string; timeLabel: string }

export function waitlistSignupInApp(p: WaitlistSignupPayload, { count }: InAppCtx): InAppContent {
  if (count > 1) return { title: `${count} new waitlist sign-ups today`, body: `Latest: ${p.discipline}.`, severity: 'info' }
  return { title: `New waitlist sign-up for ${p.discipline}`, body: `Wants to start: ${p.timeLabel.toLowerCase()}.`, severity: 'info' }
}

// ── waitlist.confirmed (to the person, no account) ───────────

export type WaitlistConfirmedPayload = { discipline: string; timeLabel: string }

export function waitlistConfirmedEmail(p: WaitlistConfirmedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: `You received this because this address was added to the ${brand.name} waitlist. It is a one-off confirmation, not a newsletter.`,
    content: {
      subject: `You're on the waitlist for ${p.discipline}`,
      preheader: 'Thanks for your interest.',
      heading: `You're on the waitlist for ${p.discipline}`,
      blocks: [
        { kind: 'p', text: `Thanks for joining the ${brand.name} waitlist for ${p.discipline} simulations.` },
        { kind: 'details', rows: [
          { label: 'Discipline', value: p.discipline },
          { label: 'When you would like to start', value: p.timeLabel },
        ] },
        { kind: 'note', text: 'If you didn’t sign up, you can ignore this email. This address won’t be added to any mailing list.' },
      ],
    },
  }
}

// ── partner.stripe_webhook_failing (partner admins) ──────────

export type StripeWebhookFailingPayload = { kind: 'signature' | 'processing' }

export function stripeWebhookFailingInApp(p: StripeWebhookFailingPayload): InAppContent {
  return {
    title: 'Payments from your Stripe account aren’t being recorded',
    body: p.kind === 'signature'
      ? 'Stripe events are being rejected because the webhook signing secret doesn’t match. Evidentize has been alerted.'
      : 'Stripe events are reaching us but couldn’t be processed. Evidentize has been alerted.',
    severity: 'critical',
  }
}

export function stripeWebhookFailingEmail(p: StripeWebhookFailingPayload, { brand }: EmailCtx): EmailRender {
  const c = stripeWebhookFailingInApp(p)
  return {
    kind: 'layout',
    reason: 'You received this because you are a partner admin. It is about a problem with your payment set-up.',
    content: {
      subject: c.title,
      preheader: c.body ?? '',
      heading: c.title,
      blocks: [
        { kind: 'p', text: c.body ?? '' },
        p.kind === 'signature'
          ? { kind: 'p', text: 'If you recently changed the webhook in your Stripe dashboard, ask your Evidentize contact to update the signing secret saved for your programme to match. Candidates can still pay, but their credits may not appear until this is fixed.' }
          : { kind: 'p', text: 'Candidates can still pay, but their credits may not appear until this is fixed. You don’t need to do anything yet.' },
      ],
      cta: { label: 'Open the partner console', url: absoluteUrl(brand.appUrl, '/partner') },
    },
  }
}

// ── partner.announcement_removed (partner admins) ────────────

export type AnnouncementRemovedPayload = { title: string; supportEmail: string }

export function announcementRemovedInApp(p: AnnouncementRemovedPayload): InAppContent {
  return {
    title: 'An Evidentize admin removed one of your announcements',
    body: `"${p.title}" no longer shows to your candidates and mentors.`,
    actionUrl: '/partner/notifications/announcements',
    severity: 'warning',
  }
}

export function announcementRemovedEmail(p: AnnouncementRemovedPayload, { brand }: EmailCtx): EmailRender {
  const c = announcementRemovedInApp(p)
  return {
    kind: 'layout',
    reason: 'You received this because you are a partner admin and it is about an announcement from your programme.',
    content: {
      subject: c.title,
      preheader: c.body ?? '',
      heading: c.title,
      blocks: [
        { kind: 'p', text: `"${p.title}" was removed by an Evidentize admin. It no longer shows as a banner, and it has been taken out of your candidates' and mentors' inboxes.` },
        { kind: 'p', text: `If you'd like to know why, write to ${p.supportEmail}.` },
      ],
      cta: { label: 'Open your announcements', url: absoluteUrl(brand.appUrl, '/partner/notifications/announcements') },
    },
  }
}

// ── partner.email_deliverability (partner admins) ────────────

export type EmailDeliverabilityPayload = {
  domain: string
  issue: 'unverified' | 'rate'
  sent?: number
  bounceRatePct?: number
  complaintRatePct?: number
}

export function emailDeliverabilityInApp(p: EmailDeliverabilityPayload): InAppContent {
  return p.issue === 'unverified'
    ? { title: `Your sending domain ${p.domain} isn’t set up yet`, body: 'Emails to your candidates are sent from this domain, so they may not be delivered until its DNS records are in place.', actionUrl: '/partner/branding', severity: 'warning' }
    : { title: `Emails from ${p.domain} are bouncing or being marked as spam`, body: `Over the last day: ${p.bounceRatePct ?? 0}% bounced, ${p.complaintRatePct ?? 0}% marked as spam.`, actionUrl: '/partner', severity: 'warning' }
}

export function emailDeliverabilityEmail(p: EmailDeliverabilityPayload, { brand }: EmailCtx): EmailRender {
  const c = emailDeliverabilityInApp(p)
  return {
    kind: 'layout',
    reason: 'You received this because you are a partner admin. It is about how emails to your candidates are delivered.',
    content: {
      subject: c.title,
      preheader: c.body ?? '',
      heading: c.title,
      blocks: p.issue === 'unverified'
        ? [
            { kind: 'p', text: `${p.domain} is set as the sending domain for your programme, but our email provider hasn’t confirmed its DNS records yet. Emails to your candidates are sent from this domain, so they may not be delivered until it does.` },
            { kind: 'p', text: 'Add the DNS records you were given for this domain, or ask your Evidentize contact to send them again.' },
          ]
        : [
            { kind: 'details', rows: [
              { label: 'Emails sent (last 24 hours)', value: String(p.sent ?? 0) },
              { label: 'Bounced', value: `${p.bounceRatePct ?? 0}%` },
              { label: 'Marked as spam', value: `${p.complaintRatePct ?? 0}%` },
            ] },
            { kind: 'p', text: 'High rates can make inbox providers block your domain. Check that candidate email addresses are correct before inviting them.' },
          ],
      cta: { label: 'Open the partner console', url: absoluteUrl(brand.appUrl, c.actionUrl ?? '/partner') },
    },
  }
}
