import { absoluteUrl } from '../brand'
import type { EmailCtx, EmailRender, InAppContent, InAppCtx } from './types'

// Spec 23 sections 7.2 and 7.3, Slice 2: mentors and partner admins.
// Candidate names are shown in-app only (the inbox is private to its
// owner); emails here are about the recipient's own access or programme.

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

// ── mentoring.candidate_assigned ─────────────────────────────

export type CandidateAssignedPayload = { candidateName: string }

export function candidateAssignedInApp(p: CandidateAssignedPayload): InAppContent {
  return { title: `${p.candidateName} has been assigned to you`, body: 'You can now see their simulations and results.', actionUrl: '/mentor' }
}

/** Sent straight away only to mentors who chose that; others get it in the
 *  daily review summary (section 6.2). */
export function candidateAssignedEmail(p: CandidateAssignedPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: `You received this because you mentor candidates for ${brand.name}.`,
    content: {
      subject: `${p.candidateName} has been assigned to you`,
      preheader: 'You can now see their simulations and results.',
      heading: `${p.candidateName} has been assigned to you`,
      blocks: [{ kind: 'p', text: `${brand.name} has assigned ${p.candidateName} to you. You can now see their simulations and results in your mentor console.` }],
      cta: { label: 'Open your mentor console', url: absoluteUrl(brand.appUrl, '/mentor') },
    },
  }
}

// ── mentoring.discipline_granted / revoked ───────────────────

export type MentorDisciplinePayload = { discipline: string }

export function mentorDisciplineGrantedInApp(p: MentorDisciplinePayload): InAppContent {
  return { title: `You can now mentor ${p.discipline}`, actionUrl: '/mentor' }
}

export function mentorDisciplineRevokedInApp(p: MentorDisciplinePayload): InAppContent {
  return { title: `You no longer mentor ${p.discipline}`, body: 'Candidates in this discipline are no longer shown to you.', actionUrl: '/mentor' }
}

// ── review_queue.submission_evaluated ────────────────────────

export type SubmissionEvaluatedPayload = { candidateName: string; simulationTitle: string }

export function submissionEvaluatedInApp(p: SubmissionEvaluatedPayload): InAppContent {
  return {
    title: `${p.candidateName}'s ${p.simulationTitle} results are in`,
    body: 'Their evaluation is ready to review.',
    actionUrl: '/mentor',
  }
}

// ── mentoring.comment_added ──────────────────────────────────

export type MentorCommentPayload = {
  simulationTitle: string
  resultsPath: string
  /** Comments on the same attempt are merged (collapse key). */
  sessionId: string
}

export function mentorCommentInApp(p: MentorCommentPayload, { count }: InAppCtx): InAppContent {
  return {
    title: count > 1 ? `${count} new comments on ${p.simulationTitle}` : `Your mentor commented on ${p.simulationTitle}`,
    actionUrl: p.resultsPath,
  }
}

/** Never quotes the comment: it is read behind sign-in. No count either, as
 *  one email can stand for several comments. */
export function mentorCommentEmail(p: MentorCommentPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: `You received this because you have a mentor through ${brand.name}. You can switch mentor feedback emails off in your notification settings.`,
    content: {
      subject: `You have new feedback on ${p.simulationTitle}`,
      preheader: 'Your mentor has left you feedback.',
      heading: `You have new feedback on ${p.simulationTitle}`,
      blocks: [{ kind: 'p', text: `Your mentor has left feedback on your work in ${p.simulationTitle}. Sign in to read it.` }],
      cta: { label: 'Read your feedback', url: absoluteUrl(brand.appUrl, p.resultsPath) },
    },
  }
}

// ── review_queue.candidate_replied ───────────────────────────

export type CandidateRepliedPayload = { candidateName: string; simulationTitle: string }

export function candidateRepliedInApp(p: CandidateRepliedPayload): InAppContent {
  return { title: `${p.candidateName} replied to your feedback on ${p.simulationTitle}`, actionUrl: '/mentor' }
}

// ── partner.team_member_joined / removed ─────────────────────

export type TeamMemberPayload = { memberName: string; roleLabel: string }

export function teamMemberJoinedInApp(p: TeamMemberPayload): InAppContent {
  return { title: `${p.memberName} joined your team as ${p.roleLabel}`, actionUrl: '/partner/team' }
}

export function teamMemberRemovedInApp(p: TeamMemberPayload): InAppContent {
  return { title: `${p.memberName} was removed from your team`, actionUrl: '/partner/team' }
}

/** Sent to the person removed. They may already have lost access, so email only. */
export type RemovedFromTeamPayload = { roleLabel: string }

export function removedFromTeamEmail(p: RemovedFromTeamPayload, { brand }: EmailCtx): EmailRender {
  return {
    kind: 'layout',
    reason: `You received this because your ${p.roleLabel.toLowerCase()} access to ${brand.name} changed. This is a service message about your account.`,
    content: {
      subject: `Your ${brand.name} access has ended`,
      preheader: `You're no longer a ${p.roleLabel.toLowerCase()} for ${brand.name}.`,
      heading: `Your ${brand.name} access has ended`,
      blocks: [
        { kind: 'p', text: `${brand.name} has removed you as a ${p.roleLabel.toLowerCase()}, so you can no longer open their console.` },
        { kind: 'p', text: `If you think this is a mistake, reply to this email to contact ${brand.name}.` },
      ],
    },
  }
}

// ── partner.discipline_changed ───────────────────────────────

export type PartnerDisciplinePayload = {
  added: string[]
  removed: string[]
  /** Candidates whose access ended because of the removal. */
  affectedCandidates: number
}

function disciplineSummary(p: PartnerDisciplinePayload): string {
  const parts: string[] = []
  if (p.added.length) parts.push(`${list(p.added)} added`)
  if (p.removed.length) parts.push(`${list(p.removed)} removed`)
  return parts.join('; ')
}

export function partnerDisciplineEmail(p: PartnerDisciplinePayload, { brand }: EmailCtx): EmailRender {
  const url = absoluteUrl(brand.appUrl, '/partner')
  return {
    kind: 'layout',
    reason: 'You received this because you are a partner admin and the disciplines offered to your programme changed.',
    content: {
      subject: 'Your programme disciplines have changed',
      preheader: disciplineSummary(p),
      heading: 'Your programme disciplines have changed',
      blocks: [
        {
          kind: 'details',
          rows: [
            ...(p.added.length ? [{ label: 'Added', value: list(p.added) }] : []),
            ...(p.removed.length ? [{ label: 'Removed', value: list(p.removed) }] : []),
          ],
        },
        ...(p.removed.length
          ? [{
              kind: 'p' as const,
              text: p.affectedCandidates
                ? `${p.affectedCandidates} candidate${p.affectedCandidates === 1 ? '' : 's'} lost access to the removed discipline${p.removed.length > 1 ? 's' : ''} and ${p.affectedCandidates === 1 ? 'has' : 'have'} been told. Results and credentials they already earned are kept.`
                : 'No candidates had access to the removed disciplines.',
            }]
          : []),
        { kind: 'note', text: 'Questions about your programme? Reply to this email.' },
      ],
      cta: { label: 'Open your partner console', url },
    },
  }
}

export function partnerDisciplineInApp(p: PartnerDisciplinePayload): InAppContent {
  return {
    title: 'Your programme disciplines have changed',
    body: disciplineSummary(p) + (p.affectedCandidates ? `. ${p.affectedCandidates} candidate${p.affectedCandidates === 1 ? '' : 's'} affected.` : '.'),
    actionUrl: '/partner',
  }
}
