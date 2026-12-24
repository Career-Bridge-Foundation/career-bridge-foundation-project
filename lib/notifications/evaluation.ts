import { supabaseServer } from '@/lib/supabase/server'
import { notify } from './notify'
import { candidateContext, resultsPath, simulationPath, simulationTitle } from './context'
import { reportEvaluationFailure, type EvaluationFailureCause } from './opsAlerts'

// Spec 23 Slice 2: the events raised by app/api/evaluate. Kept here so the
// route only gains one call per outcome. Every function never throws.

const QUALIFYING = new Set(['Distinction', 'Merit', 'Pass'])

type Base = { userId: string; slug: string; sessionId: string }

export async function notifySubmitted(b: Base): Promise<void> {
  try {
    const [ctx, title] = await Promise.all([candidateContext(b.userId), simulationTitle(b.slug)])
    await notify({
      eventKey: 'simulation.submitted',
      recipients: [{ userId: b.userId }],
      partnerId: ctx.partnerId,
      subject: { type: 'simulation_session', id: b.sessionId },
      payload: { simulationTitle: title, resultsPath: resultsPath(b.slug, b.sessionId) },
      dedupeKey: `simulation.submitted:${b.sessionId}`,
    })
  } catch (err) {
    console.error('[notifications/evaluation] submitted', err)
  }
}

/** One failure notice per session per hour, however often the candidate retries. */
export async function notifyEvaluationFailed(b: Base & { cause?: EvaluationFailureCause }): Promise<void> {
  try {
    const [ctx, title] = await Promise.all([candidateContext(b.userId), simulationTitle(b.slug)])
    const hour = new Date().toISOString().slice(0, 13)
    await notify({
      eventKey: 'evaluation.failed',
      recipients: [{ userId: b.userId }],
      partnerId: ctx.partnerId,
      subject: { type: 'simulation_session', id: b.sessionId },
      payload: { simulationTitle: title, simulationPath: simulationPath(b.slug) },
      dedupeKey: `evaluation.failed:${b.sessionId}:${hour}`,
    })
  } catch (err) {
    console.error('[notifications/evaluation] failed', err)
  }
  // Spec 23 Slice 4: ops.evaluation_failures (after the event above is
  // recorded, so it counts in the failure rate).
  await reportEvaluationFailure({ cause: b.cause ?? 'other', slug: b.slug })
}

/**
 * evaluation.completed to the candidate (email held 10 minutes, dropped if
 * the results page is seen: AC15), review_queue.submission_evaluated to
 * their mentors, and credential.revoked if this retake withdrew an earlier
 * credential without earning a new one. A qualifying retake gets
 * credential.replaced when the new credential is claimed (certifier/issue).
 */
export async function notifyEvaluationCompleted(
  b: Base & { verdictBand: string | null; credentialRevoked: boolean },
): Promise<void> {
  try {
    const [ctx, title] = await Promise.all([candidateContext(b.userId), simulationTitle(b.slug)])
    const path = resultsPath(b.slug, b.sessionId)
    const subject = { type: 'simulation_session', id: b.sessionId }

    const jobs: Promise<unknown>[] = [
      notify({
        eventKey: 'evaluation.completed',
        recipients: [{ userId: b.userId }],
        partnerId: ctx.partnerId,
        subject,
        payload: { simulationTitle: title, resultsPath: path },
        dedupeKey: `evaluation.completed:${b.sessionId}`,
      }),
    ]

    if (b.credentialRevoked && !QUALIFYING.has(b.verdictBand ?? '')) {
      jobs.push(
        notify({
          eventKey: 'credential.revoked',
          recipients: [{ userId: b.userId }],
          partnerId: ctx.partnerId,
          subject,
          payload: { simulationTitle: title, resultsPath: path, reason: 'retake' },
          dedupeKey: `credential.revoked:retake:${b.sessionId}`,
        }),
      )
    }

    const { data: mentors } = await supabaseServer
      .from('mentor_candidates')
      .select('mentor_user_id, partner_id')
      .eq('candidate_user_id', b.userId)
      .is('revoked_at', null)
    // A candidate can have mentors from more than one partner; each
    // partner's mentors get their own partner's branding.
    const byPartner = new Map<string, string[]>()
    for (const m of mentors ?? []) {
      const pid = m.partner_id as string
      byPartner.set(pid, [...(byPartner.get(pid) ?? []), m.mentor_user_id as string])
    }
    for (const [partnerId, mentorIds] of byPartner) {
      jobs.push(
        notify({
          eventKey: 'review_queue.submission_evaluated',
          recipients: mentorIds.map((userId) => ({ userId })),
          partnerId,
          subject,
          payload: { candidateName: ctx.fullName ?? 'A candidate', simulationTitle: title },
          dedupeKey: `review_queue.submission_evaluated:${b.sessionId}:${partnerId}`,
        }),
      )
    }

    await Promise.all(jobs)
  } catch (err) {
    console.error('[notifications/evaluation] completed', err)
  }
}
