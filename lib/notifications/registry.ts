import type { CategoryKey, Channel } from './categories'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx, Severity } from './templates/types'
import {
  invitationEmail, mentorAddedEmail, mentorAddedInApp,
  type InvitationPayload, type MentorAddedPayload,
} from './templates/account'
import {
  partnerTermsPublishedInApp, termsAcceptedEmail, termsAcceptedInApp, termsSender,
  termsVersionPublishedEmail, termsVersionPublishedInApp,
  type PartnerTermsPublishedPayload, type TermsAcceptedPayload, type TermsVersionPublishedPayload,
} from './templates/legal'
import { authEmail, type AuthEmailPayload, type AuthEmailTransient } from './templates/auth'
import {
  bounceComplaintEmail, bounceComplaintInApp, deliveryFailuresEmail, deliveryFailuresInApp,
  type BounceComplaintPayload, type DeliveryFailuresPayload,
} from './templates/ops'

// Spec 23 section 7: the event registry. Single source of truth for every
// event's category, channels, sender rule and templates (decision 2).
// Slice 1 registers the events whose sends existed before Spec 23 plus the
// two Slice 1 ops alerts. Later slices add their events here.

export type SenderRule = 'partner' | 'neutral'

export type EventPayloads = {
  'account.invited': InvitationPayload
  'partner.invited': InvitationPayload
  'mentoring.added': MentorAddedPayload
  'legal.terms_accepted': TermsAcceptedPayload
  'legal.terms_version_published': TermsVersionPublishedPayload
  'partner.terms_published': PartnerTermsPublishedPayload
  'auth.signup': AuthEmailPayload
  'auth.recovery': AuthEmailPayload
  'auth.magiclink': AuthEmailPayload
  'auth.email_change': AuthEmailPayload
  'auth.invite': AuthEmailPayload
  'auth.reauthentication': AuthEmailPayload
  'auth.other': AuthEmailPayload
  'ops.delivery_failures': DeliveryFailuresPayload
  'ops.bounce_complaint_rate': BounceComplaintPayload
}

export type EventKey = keyof EventPayloads

export type EventDef<P> = {
  key: EventKey
  category: CategoryKey
  /** Channels this event uses. Preferences can only narrow this. */
  channels: Channel[]
  /** P = partner sender, N = neutral (section 7). */
  sender: SenderRule | ((payload: P) => SenderRule)
  /** Default true. False when the email cannot be re-rendered later. */
  retryable?: boolean
  severity?: Severity
  /** Payload fields that are live secrets (e.g. a raw invite token in a
   *  link). Never stored in plain text: encrypted in the delivery row so the
   *  sweep can retry, and left out of the event row. See seal.ts. */
  sealedFields?: (keyof P & string)[]
  /** Short description for the admin registry viewer and delivery log. */
  description: string
  inApp?: (payload: P, ctx: InAppCtx) => InAppContent
  email?: (payload: P, ctx: EmailCtx, transient?: Record<string, unknown>) => EmailRender
}

type Registry = { [K in EventKey]: EventDef<EventPayloads[K]> }

const authDef = (key: EventKey, category: CategoryKey, description: string): EventDef<AuthEmailPayload> => ({
  key,
  category,
  channels: ['email'],
  sender: 'partner',
  retryable: false,
  description,
  email: (p, ctx, transient) => authEmail(p, ctx, transient as Partial<AuthEmailTransient> | undefined),
})

export const REGISTRY: Registry = {
  'account.invited': {
    key: 'account.invited',
    category: 'account_access',
    channels: ['email'],
    sender: 'partner',
    sealedFields: ['inviteUrl'],
    description: 'Candidate invited by a partner (token mint).',
    email: invitationEmail,
  },
  'partner.invited': {
    key: 'partner.invited',
    category: 'account_access',
    channels: ['email'],
    sender: 'partner',
    sealedFields: ['inviteUrl'],
    description: 'Partner admin, staff or team member invited.',
    email: invitationEmail,
  },
  'mentoring.added': {
    key: 'mentoring.added',
    // Being added as a mentor grants access, so it sits with account and
    // access (mandatory) rather than the candidate-facing mentoring category.
    category: 'account_access',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'Mentor added to a partner programme.',
    inApp: mentorAddedInApp,
    email: mentorAddedEmail,
  },
  'legal.terms_accepted': {
    key: 'legal.terms_accepted',
    category: 'legal',
    channels: ['in_app', 'email'],
    sender: termsSender,
    description: 'Copy of platform or programme terms the candidate accepted (Spec 19).',
    inApp: termsAcceptedInApp,
    email: termsAcceptedEmail,
  },
  'legal.terms_version_published': {
    key: 'legal.terms_version_published',
    category: 'legal',
    channels: ['in_app', 'email'],
    sender: termsSender,
    description: 'New terms version published; acceptance will be requested at next sign-in.',
    inApp: termsVersionPublishedInApp,
    email: termsVersionPublishedEmail,
  },
  'partner.terms_published': {
    key: 'partner.terms_published',
    category: 'partner_operations',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Confirmation to partner admins that new programme terms are live.',
    inApp: partnerTermsPublishedInApp,
  },
  'auth.signup': authDef('auth.signup', 'account_access', 'Supabase signup confirmation.'),
  'auth.recovery': authDef('auth.recovery', 'security', 'Supabase password recovery.'),
  'auth.magiclink': authDef('auth.magiclink', 'account_access', 'Supabase magic sign-in link.'),
  'auth.email_change': authDef('auth.email_change', 'security', 'Supabase email change confirmation.'),
  'auth.invite': authDef('auth.invite', 'account_access', 'Supabase invite.'),
  'auth.reauthentication': authDef('auth.reauthentication', 'security', 'Supabase reauthentication code.'),
  'auth.other': authDef('auth.other', 'account_access', 'Any other Supabase auth email type.'),
  'ops.delivery_failures': {
    key: 'ops.delivery_failures',
    category: 'platform_operations',
    channels: ['in_app', 'email'],
    sender: 'neutral',
    severity: 'critical',
    description: 'Email failure rate above 5% over 1 hour, or a required email failed permanently.',
    inApp: deliveryFailuresInApp,
    email: deliveryFailuresEmail,
  },
  'ops.bounce_complaint_rate': {
    key: 'ops.bounce_complaint_rate',
    category: 'platform_operations',
    channels: ['in_app', 'email'],
    sender: 'neutral',
    severity: 'critical',
    description: 'Bounce rate above 4% or complaint rate above 0.1% over 24 hours.',
    inApp: bounceComplaintInApp,
    email: bounceComplaintEmail,
  },
}

export function getEventDef(key: string): EventDef<unknown> | null {
  return Object.prototype.hasOwnProperty.call(REGISTRY, key)
    ? (REGISTRY[key as EventKey] as EventDef<unknown>)
    : null
}

export function senderFor(def: EventDef<unknown>, payload: unknown): SenderRule {
  return typeof def.sender === 'function' ? def.sender(payload) : def.sender
}
