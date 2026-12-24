import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent } from './types'

// Spec 23 section 11: the inbox item for every announcement, and the email
// for critical or legal ones. The banner itself is rendered by
// components/notifications/AnnouncementBanner.tsx from the announcement row.

export type AnnouncementPayload = {
  announcementId: string
  /** Set for partner announcements (Slice 4b): partner sender. */
  partnerId: string | null
  title: string
  body: string
  severity: 'info' | 'warning' | 'critical'
  kind: 'general' | 'maintenance' | 'legal'
  ctaLabel: string | null
  ctaUrl: string | null
  /** Maintenance window, already formatted in the recipient's timezone. */
  windowLabel: string | null
}

const INBOX_BODY_MAX = 300

function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

export function announcementInApp(p: AnnouncementPayload): InAppContent {
  const lead = p.windowLabel ? `Planned maintenance: ${p.windowLabel}. ` : ''
  return {
    title: p.title,
    body: clip(lead + p.body, INBOX_BODY_MAX),
    // The inbox links inside the app only; an https call to action stays
    // on the banner and in the email.
    actionUrl: p.ctaUrl?.startsWith('/') ? p.ctaUrl : undefined,
    severity: p.severity,
  }
}

export function announcementEmail(p: AnnouncementPayload, { brand }: EmailCtx): EmailRender {
  const paragraphs = p.body.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean)
  return {
    kind: 'layout',
    reason:
      p.kind === 'legal'
        ? `You received this because it is about the terms that apply to your ${brand.name} account.`
        : `You received this because it is an important notice about your ${brand.name} account.`,
    content: {
      subject: p.kind === 'maintenance' && p.windowLabel ? `${p.title}: ${p.windowLabel}` : p.title,
      preheader: clip(p.body, 120),
      heading: p.title,
      blocks: [
        ...(p.windowLabel ? [{ kind: 'details' as const, rows: [{ label: 'When', value: p.windowLabel }] }] : []),
        ...paragraphs.map((text) => ({ kind: 'p' as const, text })),
      ],
      ...(p.ctaLabel && p.ctaUrl
        ? { cta: { label: p.ctaLabel, url: p.ctaUrl.startsWith('/') ? absoluteUrl(p.partnerId ? brand.appUrl : brand.neutralAppUrl, p.ctaUrl) : p.ctaUrl } }
        : {}),
    },
  }
}
