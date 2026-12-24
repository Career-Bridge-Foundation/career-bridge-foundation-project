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
  creditsAddedEmail, creditsAddedInApp, credentialIssuedEmail, credentialIssuedInApp,
  credentialReplacedEmail, credentialReplacedInApp, credentialRevokedEmail, credentialRevokedInApp,
  cvScriptsReadyInApp, debriefReadyEmail, debriefReadyInApp, disciplineRemovedEmail, disciplineRemovedInApp,
  evaluationCompletedEmail, evaluationCompletedInApp, evaluationFailedEmail, evaluationFailedInApp,
  practiceFeedbackInApp, purchaseCompletedEmail, purchaseCompletedInApp, purchaseFailedEmail,
  purchaseFailedInApp, submittedInApp, welcomeEmail, welcomeInApp,
  type CreditsAddedPayload, type CredentialPayload, type CredentialRevokedPayload, type CvScriptsPayload,
  type DisciplineRemovedPayload, type EvaluationFailedPayload, type PracticePayload, type PurchasePayload,
  type SimulationPayload, type WelcomePayload,
} from './templates/candidate'
import {
  candidateAssignedInApp, mentorDisciplineGrantedInApp, mentorDisciplineRevokedInApp,
  partnerDisciplineEmail, partnerDisciplineInApp, removedFromTeamEmail, submissionEvaluatedInApp,
  teamMemberJoinedInApp, teamMemberRemovedInApp,
  type CandidateAssignedPayload, type MentorDisciplinePayload, type PartnerDisciplinePayload,
  type RemovedFromTeamPayload, type SubmissionEvaluatedPayload, type TeamMemberPayload,
} from './templates/programme'
import {
  bounceComplaintEmail, bounceComplaintInApp, deliveryFailuresEmail, deliveryFailuresInApp,
  type BounceComplaintPayload, type DeliveryFailuresPayload,
} from './templates/ops'

// Spec 23 section 7: the event registry. Single source of truth for every
// event's category, channels, sender rule and templates (decision 2).
// Slice 1 registers the events whose sends existed before Spec 23 plus the
// two Slice 1 ops alerts. Slice 2 adds the candidate, mentor and partner
// lifecycle (section 19). Later slices add their events here.
//
// Not registered yet, because the features they report on don't exist:
// mentoring.comment_added and review_queue.candidate_replied (no mentor
// comments), credential.revoked by an admin (no admin revoke action; the
// retake path is wired), simulation.assigned (reserved).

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
  // Slice 2: candidates
  'account.welcome': WelcomePayload
  'payments.credits_added': CreditsAddedPayload
  'payments.purchase_completed': PurchasePayload
  'payments.purchase_failed': PurchasePayload
  'access.discipline_removed': DisciplineRemovedPayload
  'simulation.submitted': SimulationPayload
  'evaluation.completed': SimulationPayload
  'evaluation.failed': EvaluationFailedPayload
  'credential.issued': CredentialPayload
  'credential.replaced': CredentialPayload
  'credential.revoked': CredentialRevokedPayload
  'debrief.ready': SimulationPayload
  'cv_scripts.ready': CvScriptsPayload
  'practice.feedback_ready': PracticePayload
  // Slice 2: mentors and partner admins
  'mentoring.candidate_assigned': CandidateAssignedPayload
  'mentoring.discipline_granted': MentorDisciplinePayload
  'mentoring.discipline_revoked': MentorDisciplinePayload
  'review_queue.submission_evaluated': SubmissionEvaluatedPayload
  'partner.team_member_joined': TeamMemberPayload
  'partner.team_member_removed': TeamMemberPayload
  'access.removed_from_team': RemovedFromTeamPayload
  'partner.discipline_changed': PartnerDisciplinePayload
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
  /** Per-event default when the person has no preference row (section
   *  5.3 step 5). Omit to use the category default. */
  defaultOn?: Channel[]
  /** Hold the email this long after the event (in-app is immediate). */
  emailDelayMinutes?: number
  /** Drop the held email if the person has already seen the result: the
   *  inbox item was read, or the page called markSubjectSeen (AC15). */
  skipEmailIfSeen?: boolean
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

  // ── Slice 2: candidates (section 7.1) ────────────────────────
  'account.welcome': {
    key: 'account.welcome',
    category: 'account_access',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'First token redemption or first simulation activation.',
    inApp: welcomeInApp,
    email: welcomeEmail,
  },
  'payments.credits_added': {
    key: 'payments.credits_added',
    category: 'payments',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'Credits added by a sponsor code or a partner.',
    inApp: creditsAddedInApp,
    email: creditsAddedEmail,
  },
  'payments.purchase_completed': {
    key: 'payments.purchase_completed',
    category: 'payments',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'Stripe checkout paid; credits minted.',
    inApp: purchaseCompletedInApp,
    email: purchaseCompletedEmail,
  },
  'payments.purchase_failed': {
    key: 'payments.purchase_failed',
    category: 'payments',
    channels: ['in_app', 'email'],
    sender: 'partner',
    severity: 'warning',
    description: 'Stripe delayed payment failed; no credits minted.',
    inApp: purchaseFailedInApp,
    email: purchaseFailedEmail,
  },
  'access.discipline_removed': {
    key: 'access.discipline_removed',
    category: 'account_access',
    channels: ['in_app', 'email'],
    sender: 'partner',
    severity: 'warning',
    description: 'Candidate lost access to a discipline (partner range narrowed or partner edit).',
    inApp: disciplineRemovedInApp,
    email: disciplineRemovedEmail,
  },
  'simulation.submitted': {
    key: 'simulation.submitted',
    category: 'simulation_progress',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Final task submitted for evaluation.',
    inApp: submittedInApp,
  },
  'evaluation.completed': {
    key: 'evaluation.completed',
    category: 'results_and_credentials',
    channels: ['in_app', 'email'],
    sender: 'partner',
    emailDelayMinutes: 10,
    skipEmailIfSeen: true,
    description: 'Results stored. Email only if the results page is not seen within 10 minutes.',
    inApp: evaluationCompletedInApp,
    email: evaluationCompletedEmail,
  },
  'evaluation.failed': {
    key: 'evaluation.failed',
    category: 'simulation_progress',
    channels: ['in_app', 'email'],
    defaultOn: ['in_app', 'email'],
    sender: 'partner',
    severity: 'warning',
    description: 'Evaluation failed after submission.',
    inApp: evaluationFailedInApp,
    email: evaluationFailedEmail,
  },
  'credential.issued': {
    key: 'credential.issued',
    category: 'results_and_credentials',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'Credential issued in Certifier (replaces Certifier\'s own email, decision D1).',
    inApp: credentialIssuedInApp,
    email: credentialIssuedEmail,
  },
  'credential.replaced': {
    key: 'credential.replaced',
    category: 'results_and_credentials',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'A retake replaced an earlier credential; new link issued (AC16).',
    inApp: credentialReplacedInApp,
    email: credentialReplacedEmail,
  },
  'credential.revoked': {
    key: 'credential.revoked',
    category: 'results_and_credentials',
    channels: ['in_app', 'email'],
    sender: 'partner',
    severity: 'warning',
    description: 'Credential withdrawn with no replacement (retake did not qualify).',
    inApp: credentialRevokedInApp,
    email: credentialRevokedEmail,
  },
  'debrief.ready': {
    key: 'debrief.ready',
    category: 'results_and_credentials',
    channels: ['in_app', 'email'],
    sender: 'partner',
    emailDelayMinutes: 10,
    skipEmailIfSeen: true,
    description: 'Debrief summary ready to review. Email only if not seen within 10 minutes.',
    inApp: debriefReadyInApp,
    email: debriefReadyEmail,
  },
  'cv_scripts.ready': {
    key: 'cv_scripts.ready',
    category: 'results_and_credentials',
    channels: ['in_app'],
    sender: 'partner',
    description: 'CV and LinkedIn scripts generated (Spec 17).',
    inApp: cvScriptsReadyInApp,
  },
  'practice.feedback_ready': {
    key: 'practice.feedback_ready',
    category: 'simulation_progress',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Practice Trial feedback generated.',
    inApp: practiceFeedbackInApp,
  },

  // ── Slice 2: mentors and partner admins (sections 7.2, 7.3) ──
  'mentoring.candidate_assigned': {
    key: 'mentoring.candidate_assigned',
    category: 'review_queue',
    // Email arrives with the mentor digest in Slice 3.
    channels: ['in_app'],
    sender: 'partner',
    description: 'Candidate assigned to a mentor.',
    inApp: candidateAssignedInApp,
  },
  'mentoring.discipline_granted': {
    key: 'mentoring.discipline_granted',
    category: 'account_access',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Mentor can now mentor a discipline.',
    inApp: mentorDisciplineGrantedInApp,
  },
  'mentoring.discipline_revoked': {
    key: 'mentoring.discipline_revoked',
    category: 'account_access',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Mentor no longer mentors a discipline.',
    inApp: mentorDisciplineRevokedInApp,
  },
  'review_queue.submission_evaluated': {
    key: 'review_queue.submission_evaluated',
    category: 'review_queue',
    // Push in Slice 5, daily email digest in Slice 3.
    channels: ['in_app'],
    sender: 'partner',
    description: 'A candidate assigned to the mentor has new results.',
    inApp: submissionEvaluatedInApp,
  },
  'partner.team_member_joined': {
    key: 'partner.team_member_joined',
    category: 'partner_operations',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Someone accepted an invite to the partner team.',
    inApp: teamMemberJoinedInApp,
  },
  'partner.team_member_removed': {
    key: 'partner.team_member_removed',
    category: 'partner_operations',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Someone was removed from the partner team (told to the other admins).',
    inApp: teamMemberRemovedInApp,
  },
  'access.removed_from_team': {
    key: 'access.removed_from_team',
    // The removed person's half of partner.team_member_removed. Losing
    // access is account and access (mandatory), and they may no longer
    // reach an inbox, so it is email only.
    category: 'account_access',
    channels: ['email'],
    sender: 'partner',
    description: 'Email to the person removed from a partner team.',
    email: removedFromTeamEmail,
  },
  'partner.discipline_changed': {
    key: 'partner.discipline_changed',
    category: 'partner_operations',
    channels: ['in_app', 'email'],
    sender: 'neutral',
    description: 'Evidentize added or removed disciplines for the partner.',
    inApp: partnerDisciplineInApp,
    email: partnerDisciplineEmail,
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
