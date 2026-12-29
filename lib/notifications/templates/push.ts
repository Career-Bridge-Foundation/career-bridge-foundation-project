import type { PushContent } from './types'

// Spec 23 section 12.4: lock-screen text. Every line here is generic on
// purpose: no scores, verdicts, simulation titles, candidate or partner
// names. The person taps through to the detail, behind sign-in. These take
// no payload, so they can't leak one; lib/notifications/pushSafety.ts
// checks again at send time.

const fixed = (title: string, body?: string, url?: string) => (): PushContent => ({ title, body, url })

export const PUSH = {
  // Candidates
  evaluationCompleted: fixed('Your results are ready', 'Open to see how you did.'),
  evaluationFailed: fixed("Your evaluation didn't finish", 'Open to try again.'),
  credentialIssued: fixed('You have a new credential', 'Open to see it in your portfolio.'),
  credentialReplaced: fixed('Your credential has been updated', 'Open to see the latest version.'),
  debriefReady: fixed('Your debrief summary is ready'),
  cvScriptsReady: fixed('Your CV suggestions are ready'),
  practiceFeedbackReady: fixed('Your practice feedback is ready'),
  mentorComment: fixed('You have new feedback from your mentor', 'Open to read it.'),
  // Mentors, reviewers, content developers
  candidateAssigned: fixed('You have a new candidate to mentor'),
  submissionEvaluated: fixed('A submission is ready for your review'),
  candidateReplied: fixed('A candidate replied to your feedback'),
  contentSubmitted: fixed('A simulation is ready for review'),
  contentComment: fixed('New review comments on a simulation'),
  // Partner admins
  allocationExhausted: fixed('Your programme has run out of credits', 'Candidates can’t start new simulations until more are added.'),
  // Admins: critical platform alerts only
  opsAlert: fixed('Platform alert', 'Open the admin console for details.'),
} as const
