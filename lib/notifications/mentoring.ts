import { supabaseServer } from '@/lib/supabase/server'
import { notify } from './notify'
import { candidateContext, resultsPath, simulationTitle } from './context'

// Spec 23 sections 7.1 and 7.2, Slice 2: mentor comments and candidate
// replies.
//
// NOT CALLED YET: the platform has no mentor comments or shared coach notes.
// When that feature is built, its routes call these two functions after the
// comment is saved. Both fail soft: a notification problem never fails the
// comment itself.

/** Active assignments only: nobody is notified about a mentor or candidate
 *  who is no longer theirs. */
async function assignments(candidateUserId: string, mentorUserId?: string) {
  let q = supabaseServer
    .from('mentor_candidates')
    .select('mentor_user_id, partner_id')
    .eq('candidate_user_id', candidateUserId)
    .is('revoked_at', null)
  if (mentorUserId) q = q.eq('mentor_user_id', mentorUserId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({ mentorUserId: r.mentor_user_id as string, partnerId: r.partner_id as string }))
}

/** mentoring.comment_added: a mentor commented on, or shared a note about,
 *  the candidate's submission. Several in 15 minutes make one inbox item,
 *  one push and one email. */
export async function notifyMentorComment(args: {
  commentId: string
  candidateUserId: string
  mentorUserId: string
  slug: string
  sessionId: string
}): Promise<void> {
  try {
    const [assignment] = await assignments(args.candidateUserId, args.mentorUserId)
    if (!assignment) return
    await notify({
      eventKey: 'mentoring.comment_added',
      recipients: [{ userId: args.candidateUserId }],
      partnerId: assignment.partnerId,
      actorUserId: args.mentorUserId,
      subject: { type: 'mentor_comment', id: args.commentId },
      payload: {
        simulationTitle: await simulationTitle(args.slug),
        resultsPath: resultsPath(args.slug, args.sessionId),
        sessionId: args.sessionId,
      },
      dedupeKey: `mentoring.comment_added:${args.commentId}`,
    })
  } catch (err) {
    console.error('[notifications/mentoring] comment', err)
  }
}

/** review_queue.candidate_replied: to the mentor whose comment it answers. */
export async function notifyCandidateReplied(args: {
  replyId: string
  candidateUserId: string
  mentorUserId: string
  slug: string
  sessionId: string
}): Promise<void> {
  try {
    const [assignment] = await assignments(args.candidateUserId, args.mentorUserId)
    if (!assignment) return
    const [ctx, title] = await Promise.all([candidateContext(args.candidateUserId), simulationTitle(args.slug)])
    await notify({
      eventKey: 'review_queue.candidate_replied',
      recipients: [{ userId: args.mentorUserId }],
      partnerId: assignment.partnerId,
      actorUserId: args.candidateUserId,
      subject: { type: 'mentor_comment', id: args.replyId },
      payload: { candidateName: ctx.fullName ?? 'A candidate', simulationTitle: title },
      dedupeKey: `review_queue.candidate_replied:${args.replyId}`,
    })
  } catch (err) {
    console.error('[notifications/mentoring] reply', err)
  }
}
