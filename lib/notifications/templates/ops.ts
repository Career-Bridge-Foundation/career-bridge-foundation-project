import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent } from './types'

// ops.delivery_failures, ops.bounce_complaint_rate (Spec 23 section 7.4).
// Admin alerts: neutral sender, in-app to admin and super_admin, email to
// the ops address (decision D5).

export type DeliveryFailuresPayload = {
  windowLabel: string
  failed: number
  attempted: number
  /** Percentage, one decimal place. */
  ratePct: number
  mandatoryFailed: number
  /** One line about what triggered the alert. */
  trigger: 'rate' | 'mandatory'
}

export function deliveryFailuresInApp(p: DeliveryFailuresPayload): InAppContent {
  return {
    title:
      p.trigger === 'mandatory'
        ? `${p.mandatoryFailed} required email${p.mandatoryFailed === 1 ? '' : 's'} failed permanently`
        : `Email failure rate is ${p.ratePct}% over the ${p.windowLabel}`,
    body: `${p.failed} of ${p.attempted} deliveries failed. Check the delivery log.`,
    actionUrl: '/admin/notifications/deliveries?status=failed',
    severity: 'critical',
  }
}

export function deliveryFailuresEmail(p: DeliveryFailuresPayload, { brand }: EmailCtx): EmailRender {
  const inApp = deliveryFailuresInApp(p)
  return {
    kind: 'layout',
    reason: 'You received this because this address is the Evidentize operations alert address.',
    content: {
      subject: `[Evidentize ops] ${inApp.title}`,
      preheader: inApp.body ?? '',
      heading: inApp.title,
      blocks: [
        {
          kind: 'details',
          rows: [
            { label: 'Window', value: p.windowLabel },
            { label: 'Failed', value: String(p.failed) },
            { label: 'Attempted', value: String(p.attempted) },
            { label: 'Failure rate', value: `${p.ratePct}%` },
            { label: 'Required emails failed', value: String(p.mandatoryFailed) },
          ],
        },
        { kind: 'p', text: 'Failed deliveries have used all their retries. Re-queue them from the delivery log once the cause is fixed.' },
      ],
      cta: { label: 'Open the delivery log', url: absoluteUrl(brand.neutralAppUrl, inApp.actionUrl!) },
    },
  }
}

export type BounceComplaintPayload = {
  sent: number
  bounced: number
  complained: number
  bounceRatePct: number
  complaintRatePct: number
}

export function bounceComplaintInApp(p: BounceComplaintPayload): InAppContent {
  return {
    title: `Bounce ${p.bounceRatePct}% / complaints ${p.complaintRatePct}% over 24 hours`,
    body: 'Above the safe thresholds (bounces 4%, complaints 0.1%). Sender reputation is at risk.',
    actionUrl: '/admin/notifications/deliveries?status=bounced',
    severity: 'critical',
  }
}

export function bounceComplaintEmail(p: BounceComplaintPayload, { brand }: EmailCtx): EmailRender {
  const inApp = bounceComplaintInApp(p)
  return {
    kind: 'layout',
    reason: 'You received this because this address is the Evidentize operations alert address.',
    content: {
      subject: `[Evidentize ops] ${inApp.title}`,
      preheader: inApp.body ?? '',
      heading: 'Email deliverability is at risk',
      blocks: [
        {
          kind: 'details',
          rows: [
            { label: 'Sent (24 hours)', value: String(p.sent) },
            { label: 'Bounced', value: `${p.bounced} (${p.bounceRatePct}%)` },
            { label: 'Complaints', value: `${p.complained} (${p.complaintRatePct}%)` },
          ],
        },
        { kind: 'p', text: 'Resend and mailbox providers may throttle or block sending above these rates. Bounced and complaining addresses are already suppressed.' },
      ],
      cta: { label: 'Open the delivery log', url: absoluteUrl(brand.neutralAppUrl, inApp.actionUrl!) },
    },
  }
}
