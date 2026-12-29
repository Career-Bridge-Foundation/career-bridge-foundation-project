import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx } from './types'

// legal.terms_accepted, legal.terms_version_published, partner.terms_published
// (moved from lib/email/templates/terms-accepted.ts and
// terms-version-published.ts; Spec 19 behaviour unchanged).

export type TermsDocumentType = 'platform_terms' | 'partner_programme_terms'

function documentLabel(documentType: TermsDocumentType, brandName: string): string {
  return documentType === 'platform_terms'
    ? 'Evidentize Platform Terms of Service'
    : `${brandName} Programme Terms`
}

/** Platform terms are Evidentize's document; programme terms are the partner's. */
export function termsSender(p: { documentType: TermsDocumentType }): 'partner' | 'neutral' {
  return p.documentType === 'platform_terms' ? 'neutral' : 'partner'
}

export type TermsAcceptedPayload = {
  documentType: TermsDocumentType
  version: string
  /** ISO timestamp. */
  acceptedAt: string
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London',
  }) + ' (UK time)'
}

export function termsAcceptedEmail(p: TermsAcceptedPayload, { brand }: EmailCtx): EmailRender {
  const label = documentLabel(p.documentType, brand.name)
  return {
    kind: 'layout',
    reason: 'You received this as your record of terms you accepted. It is a required service message, so it cannot be switched off.',
    content: {
      subject: `Your acceptance of the ${label}`,
      preheader: 'Keep this email for your records.',
      heading: `You accepted the ${label}`,
      blocks: [
        { kind: 'p', text: `This confirms your acceptance with ${brand.name}.` },
        {
          kind: 'details',
          rows: [
            { label: 'Document', value: label },
            { label: 'Version', value: p.version },
            { label: 'Accepted', value: formatWhen(p.acceptedAt) },
          ],
        },
        { kind: 'note', text: 'Keep this email for your records. You can review what you accepted at any time from your account.' },
      ],
    },
  }
}

export function termsAcceptedInApp(p: TermsAcceptedPayload, { brandName }: InAppCtx): InAppContent {
  const label = documentLabel(p.documentType, brandName)
  return {
    title: `You accepted the ${label}`,
    body: `Version ${p.version}. A copy has been sent to your email.`,
    actionUrl: p.documentType === 'platform_terms' ? '/legal/terms' : undefined,
  }
}

export type TermsVersionPublishedPayload = {
  documentType: TermsDocumentType
  version: string
}

export function termsVersionPublishedEmail(p: TermsVersionPublishedPayload, { brand }: EmailCtx): EmailRender {
  const label = documentLabel(p.documentType, brand.name)
  return {
    kind: 'layout',
    reason: 'You received this because it changes terms you have accepted. It is a required service message, so it cannot be switched off.',
    content: {
      subject: `Updated: ${label}`,
      preheader: 'You will be asked to review and accept it next time you sign in.',
      heading: `A new version of the ${label} is available`,
      blocks: [
        {
          kind: 'p',
          text: `${brand.name} has published an updated version. You'll be asked to review and accept it the next time you sign in. Nothing changes for you until then, and your current session isn't affected.`,
        },
      ],
      cta: { label: 'Review the new terms', url: absoluteUrl(brand.appUrl, '/accept-terms') },
    },
  }
}

export function termsVersionPublishedInApp(p: TermsVersionPublishedPayload, { brandName }: InAppCtx): InAppContent {
  const label = documentLabel(p.documentType, brandName)
  return {
    title: `${p.documentType === 'platform_terms' ? 'Evidentize' : brandName} updated the ${label}`,
    body: 'Review and accept the new version to keep starting simulations.',
    actionUrl: '/accept-terms',
    severity: 'warning',
  }
}

export type PartnerTermsPublishedPayload = { version: string }

export function partnerTermsPublishedInApp(p: PartnerTermsPublishedPayload): InAppContent {
  return {
    title: `Programme terms version ${p.version} is live`,
    body: 'Candidates who accepted an earlier version will be asked to accept this one at their next sign-in.',
    actionUrl: '/partner/terms',
  }
}
