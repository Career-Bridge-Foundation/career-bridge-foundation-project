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
  candidateAssignedEmail,
  candidateAssignedInApp, mentorDisciplineGrantedInApp, mentorDisciplineRevokedInApp,
  partnerDisciplineEmail, partnerDisciplineInApp, removedFromTeamEmail, submissionEvaluatedInApp,
  teamMemberJoinedInApp, teamMemberRemovedInApp,
  type CandidateAssignedPayload, type MentorDisciplinePayload, type PartnerDisciplinePayload,
  type RemovedFromTeamPayload, type SubmissionEvaluatedPayload, type TeamMemberPayload,
} from './templates/programme'
import { digestEmail, type DigestPayload } from './templates/digest'
import {
  allocationExhaustedEmail, allocationExhaustedInApp, type AllocationExhaustedPayload,
  allocationLowEmail, allocationLowInApp, type AllocationLowPayload,
  candidateRedeemedEmail, candidateRedeemedInApp, type CandidateRedeemedPayload,
  codeExhaustedInApp, type CodePayload,
  codeExpiringEmail, codeExpiringInApp, type CodeExpiringPayload,
  codeRevokedInApp, type CodeRevokedPayload,
  inviteExpiringInApp, type InviteExpiringPayload,
  partnerWeeklyEmail, type PartnerWeeklyPayload,
  paymentReceivedEmail, type PaymentReceivedPayload,
  seatThresholdEmail, seatThresholdInApp, type SeatThresholdPayload,
  tokensUnredeemedEmail, tokensUnredeemedInApp, type TokensUnredeemedPayload,
} from './templates/partnerOps'
import {
  creditsUnusedEmail, creditsUnusedInApp, type CreditsUnusedPayload,
  simulationStalledEmail, simulationStalledInApp, type SimulationStalledPayload,
} from './templates/reminders'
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
  // Slice 3: summaries
  'digest.daily': DigestPayload
  'digest.weekly': DigestPayload
  // Slice 3: reminders
  'reminders.credits_unused': CreditsUnusedPayload
  'reminders.simulation_stalled': SimulationStalledPayload
  // Slice 3: partner operations
  'partner.invite_expiring': InviteExpiringPayload
  'partner.tokens_unredeemed': TokensUnredeemedPayload
  'partner.candidate_redeemed': CandidateRedeemedPayload
  'partner.allocation_low': AllocationLowPayload
  'partner.allocation_exhausted': AllocationExhaustedPayload
  'partner.seat_commitment_threshold': SeatThresholdPayload
  'partner.code_exhausted': CodePayload
  'partner.code_expiring': CodeExpiringPayload
  'partner.code_revoked': CodeRevokedPayload
  'partner.payment_received': PaymentReceivedPayload
  'partner_digest.weekly': PartnerWeeklyPayload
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
  /** Send through quiet hours (21:00 to 08:00 local). Mandatory-category
   *  and critical events are urgent anyway; see isUrgent(). */
  urgent?: boolean
  /** Email goes to the recipient's daily or weekly digest unless they chose
   *  otherwise for the category (e.g. the mentor review queue). */
  defaultDigest?: 'daily' | 'weekly'
  /** Merge repeats into one unread inbox item within a window (section
   *  5.4.6), e.g. many redemptions in an hour. In-app only. */
  collapse?: { key: (payload: P) => string; windowMinutes: number }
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
    // Email goes in the daily review summary unless the mentor chose otherwise.
    channels: ['in_app', 'email'],
    sender: 'partner',
    defaultDigest: 'daily',
    description: 'Candidate assigned to a mentor.',
    inApp: candidateAssignedInApp,
    email: candidateAssignedEmail,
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

  // ── Slice 3: summaries (AC22) ────────────────────────────────
  'digest.daily': {
    key: 'digest.daily',
    category: 'digests',
    channels: ['email'],
    sender: 'partner',
    description: 'Daily summary of unread items the person chose to get as a digest, or that went over the daily cap.',
    email: digestEmail,
  },
  'digest.weekly': {
    key: 'digest.weekly',
    category: 'digests',
    channels: ['email'],
    sender: 'partner',
    description: 'Weekly summary (Monday 08:00 local).',
    email: digestEmail,
  },

  // ── Slice 3: reminders (AC19) ────────────────────────────────
  // Raised only by the hourly sweep (lib/notifications/reminders.ts), in the
  // candidate's daytime, so they never wait out quiet hours and go stale.
  'reminders.credits_unused': {
    key: 'reminders.credits_unused',
    category: 'reminders',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'Credits granted, no activation after 3 days, then 10. Two sends maximum.',
    inApp: creditsUnusedInApp,
    email: creditsUnusedEmail,
  },
  'reminders.simulation_stalled': {
    key: 'reminders.simulation_stalled',
    category: 'reminders',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'Simulation in progress with no activity for 2 days, then 7. Two sends maximum.',
    inApp: simulationStalledInApp,
    email: simulationStalledEmail,
  },

  // ── Slice 3: partner operations (section 7.3) ────────────────
  // Recipients: lib/notifications/partnerOps.ts partnerOpsRecipients().
  'partner.invite_expiring': {
    key: 'partner.invite_expiring',
    category: 'partner_operations',
    channels: ['in_app'],
    sender: 'partner',
    collapse: { key: () => 'partner.invite_expiring', windowMinutes: 24 * 60 },
    description: 'Pending team invite within 48 hours of expiry.',
    inApp: inviteExpiringInApp,
  },
  'partner.tokens_unredeemed': {
    key: 'partner.tokens_unredeemed',
    category: 'partner_operations',
    channels: ['in_app', 'email'],
    sender: 'partner',
    description: 'Candidate invite links expiring within 48 hours unredeemed, batched per expiry day.',
    inApp: tokensUnredeemedInApp,
    email: tokensUnredeemedEmail,
  },
  'partner.candidate_redeemed': {
    key: 'partner.candidate_redeemed',
    category: 'partner_operations',
    channels: ['in_app', 'email'],
    sender: 'partner',
    collapse: { key: () => 'partner.candidate_redeemed', windowMinutes: 60 },
    defaultDigest: 'daily',
    description: 'Candidate redeemed a token or code. In-app collapsed hourly; email in the daily summary.',
    inApp: candidateRedeemedInApp,
    email: candidateRedeemedEmail,
  },
  'partner.allocation_low': {
    key: 'partner.allocation_low',
    category: 'partner_operations',
    channels: ['in_app', 'email'],
    sender: 'neutral',
    severity: 'warning',
    description: 'Committed credits left fell below a threshold (default 20% and 10%).',
    inApp: allocationLowInApp,
    email: allocationLowEmail,
  },
  'partner.allocation_exhausted': {
    key: 'partner.allocation_exhausted',
    category: 'partner_operations',
    channels: ['in_app', 'email'],
    sender: 'neutral',
    severity: 'critical',
    description: 'All committed credits used; candidates are on the buffer or stopped.',
    inApp: allocationExhaustedInApp,
    email: allocationExhaustedEmail,
  },
  'partner.seat_commitment_threshold': {
    key: 'partner.seat_commitment_threshold',
    category: 'partner_operations',
    channels: ['in_app', 'email'],
    sender: 'neutral',
    description: 'Seats in use reached 80% or 100% of volume_commitment_seats.',
    inApp: seatThresholdInApp,
    email: seatThresholdEmail,
  },
  'partner.code_exhausted': {
    key: 'partner.code_exhausted',
    category: 'partner_operations',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Sponsor code reached max_redemptions.',
    inApp: codeExhaustedInApp,
  },
  'partner.code_expiring': {
    key: 'partner.code_expiring',
    category: 'partner_operations',
    channels: ['in_app', 'email'],
    sender: 'partner',
    collapse: { key: () => 'partner.code_expiring', windowMinutes: 24 * 60 },
    description: 'Active code within 7 days of expiry with redemptions left.',
    inApp: codeExpiringInApp,
    email: codeExpiringEmail,
  },
  'partner.code_revoked': {
    key: 'partner.code_revoked',
    category: 'partner_operations',
    channels: ['in_app'],
    sender: 'partner',
    description: 'Single or batch code revoke: confirmation to the admin, notice to other admins.',
    inApp: codeRevokedInApp,
  },
  'partner.payment_received': {
    key: 'partner.payment_received',
    category: 'partner_operations',
    channels: ['email'],
    sender: 'partner',
    defaultDigest: 'daily',
    description: "Candidate purchase on the partner's Stripe. Daily summary by default.",
    email: paymentReceivedEmail,
  },
  'partner_digest.weekly': {
    key: 'partner_digest.weekly',
    category: 'partner_digest',
    channels: ['email'],
    sender: 'neutral',
    description: 'Monday 08:00 partner admin local time: redemptions, completions, credentials, credits left, codes expiring.',
    email: partnerWeeklyEmail,
  },
}

export function getEventDef(key: string): EventDef<unknown> | null {
  return Object.prototype.hasOwnProperty.call(REGISTRY, key)
    ? (REGISTRY[key as EventKey] as EventDef<unknown>)
    : null
}

/** Whether an email may go out during the recipient's quiet hours. */
export function isUrgent(def: EventDef<unknown>, mandatory: boolean): boolean {
  if (def.urgent !== undefined) return def.urgent
  return mandatory || def.severity === 'critical' || def.key.startsWith('auth.')
}

export const isDigestEvent = (key: string) => key === 'digest.daily' || key === 'digest.weekly'

export function senderFor(def: EventDef<unknown>, payload: unknown): SenderRule {
  return typeof def.sender === 'function' ? def.sender(payload) : def.sender
}
