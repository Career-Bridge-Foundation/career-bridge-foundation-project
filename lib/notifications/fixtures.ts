import type { EventKey, EventPayloads } from './registry'

// Made-up data for template previews (Spec 23 sections 9.1.5 and 16.3): the
// admin registry viewer and the dev email test route. Never real people.
// auth.* events aren't here: they need only their action type.

const AT = '2026-01-15T10:30:00.000Z'
const SIM = 'Vitara Health Product Launch'
const SESSION = '00000000-0000-0000-0000-000000000000'
const RESULTS = `/simulate/vitara-health/results?session_id=${SESSION}`
const SUPPORT = 'support@evidentize.io'
const OPS = {
  title: 'Example alert',
  body: 'This is what a platform alert looks like.',
  rows: [{ label: 'Failures in the last hour', value: '4' }],
  actionPath: '/admin/notifications',
  actionLabel: 'Open the admin console',
}
const CONTENT = { simulationTitle: SIM, slug: 'vitara-health', actorName: 'Sam Example' }

export const FIXTURES: { [K in EventKey]?: EventPayloads[K] } = {
  'account.invited': { inviteUrl: 'https://app.evidentize.io/redeem?token=example', expiresInDays: 7 },
  'partner.invited': { inviteUrl: 'https://app.evidentize.io/accept-invite?token=example', expiresInDays: 7, roleLabel: 'Partner Admin' },
  'mentoring.added': { consoleUrl: '/mentor' },
  'legal.terms_accepted': { documentType: 'partner_programme_terms', version: '2.1', acceptedAt: AT },
  'legal.terms_version_published': { documentType: 'partner_programme_terms', version: '2.1' },
  'ops.delivery_failures': { windowLabel: 'last hour', failed: 6, attempted: 80, ratePct: 7.5, mandatoryFailed: 1, trigger: 'rate' },
  'ops.bounce_complaint_rate': { sent: 400, bounced: 22, complained: 1, bounceRatePct: 5.5, complaintRatePct: 0.25 },
  // Candidates
  'account.welcome': { firstName: 'Ada' },
  'payments.credits_added': { credits: 3, source: 'sponsor_code' },
  'payments.purchase_completed': { packLabel: 'Starter pack', credits: 3, amount: '£12.00' },
  'payments.purchase_failed': { packLabel: 'Starter pack', credits: 3 },
  'access.discipline_removed': { disciplines: ['Cyber Security'], hadInProgress: true },
  'evaluation.completed': { simulationTitle: SIM, resultsPath: RESULTS },
  'evaluation.failed': { simulationTitle: SIM, simulationPath: '/simulate/vitara-health' },
  'credential.issued': { simulationTitle: SIM, credentialUrl: 'https://credsverse.com/credentials/example', resultsPath: RESULTS },
  'credential.replaced': { simulationTitle: SIM, credentialUrl: 'https://credsverse.com/credentials/example-2', resultsPath: RESULTS },
  'credential.revoked': { simulationTitle: SIM, resultsPath: RESULTS, reason: 'retake' },
  'debrief.ready': { simulationTitle: SIM, resultsPath: RESULTS },
  'mentoring.comment_added': { simulationTitle: SIM, resultsPath: RESULTS, sessionId: SESSION },
  'reminders.credits_unused': { credits: 2, step: 1 },
  'reminders.simulation_stalled': { simulationTitle: SIM, simulationPath: '/simulate/vitara-health', step: 1 },
  // Mentors and partner admins
  'mentoring.candidate_assigned': { candidateName: 'Ada Example' },
  'access.removed_from_team': { roleLabel: 'Mentor' },
  'partner.discipline_changed': { added: ['Business Analysis'], removed: ['Cyber Security'], affectedCandidates: 4 },
  'partner.candidate_redeemed': { candidateName: 'Ada Example', via: 'code' },
  'partner.tokens_unredeemed': { count: 5, expiresOn: '17 January 2026' },
  'partner.allocation_low': { remaining: 18, committed: 100, thresholdPct: 20 },
  'partner.allocation_exhausted': { committed: 100, bufferLeft: 0 },
  'partner.seat_commitment_threshold': { consumed: 80, committed: 100, pct: 80 },
  'partner.code_expiring': { code: 'cohort25a3f9k2', label: 'Spring cohort', expiresOn: '22 January 2026', redemptionsLeft: 12 },
  'partner.payment_received': { candidateName: 'Ada Example', packLabel: 'Starter pack', amount: '£12.00' },
  'partner_digest.weekly': {
    partnerName: 'Example Academy', periodLabel: '5 to 11 January 2026',
    redemptions: 14, completions: 9, credentials: 6, creditsLeft: 42, codesExpiring: 1,
  },
  'partner.stripe_webhook_failing': { kind: 'signature' },
  'partner.email_deliverability': { domain: 'mail.example.org', issue: 'rate', sent: 200, bounceRatePct: 6, complaintRatePct: 0.5 },
  'partner.announcement_removed': { title: 'Example announcement', supportEmail: SUPPORT },
  'partner.suspended': { partnerName: 'Example Academy', supportEmail: SUPPORT },
  'partner.restored': { partnerName: 'Example Academy', supportEmail: SUPPORT },
  // Summaries
  'digest.daily': { period: 'daily', items: [{ label: 'Review work', title: `Ada Example's ${SIM} results are in`, url: '/mentor' }], moreCount: 2, inboxPath: '/mentor/notifications' },
  'digest.weekly': { period: 'weekly', items: [{ label: 'Review work', title: `Ada Example's ${SIM} results are in`, url: '/mentor' }], moreCount: 2, inboxPath: '/mentor/notifications' },
  // Security and access
  'security.password_changed': { at: AT },
  'security.email_changed': { oldEmail: 'old@example.com', newEmail: 'new@example.com', at: AT, audience: 'old', byAdmin: true },
  'security.new_sign_in': { device: 'Chrome on Windows', country: 'United Kingdom', at: AT },
  'security.role_changed': { fromLabel: 'Mentor', toLabel: 'Partner Admin', at: AT },
  'security.account_deleted': { at: AT },
  'security.oauth_linked': { provider: 'Google', at: AT },
  'security.account_changed': { change: 'mfa_enrolled', at: AT },
  'access.account_suspended': { via: 'platform', supportEmail: SUPPORT },
  'access.account_restored': { via: 'platform', supportEmail: SUPPORT },
  // Content workflow
  'content.submitted_for_review': CONTENT,
  'content.approved': CONTENT,
  'content.rejected': { ...CONTENT, note: 'Task 2 needs a clearer brief.' },
  'content.unpublished': CONTENT,
  'content.certified': CONTENT,
  'content.cert_rejected': { ...CONTENT, note: 'The rubric needs a second look.' },
  // Platform
  'ops.evaluation_failures': OPS,
  'ops.certifier_failures': OPS,
  'ops.stripe_webhook_failures': OPS,
  'waitlist.confirmed': { discipline: 'Data Analysis', timeLabel: 'Evenings' },
  'announcement.email': {
    announcementId: SESSION, partnerId: null, title: 'Planned maintenance', body: 'The platform will be unavailable for a short time.',
    severity: 'critical', kind: 'maintenance', ctaLabel: null, ctaUrl: null, windowLabel: '15 January 2026, 22:00 to 23:00',
  },
}
