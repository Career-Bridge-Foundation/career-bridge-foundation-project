import { supabaseServer } from '@/lib/supabase/server'
import { notify } from './notify'

// Spec 23 Slice 6: portfolio share prompts (section 7, portfolio.share_prompt).
// After a credential is issued: the first, the third, or a Distinction.
// One prompt per issuance at most, milestones first. A Distinction prompts
// at most once every 30 days, so a run of them doesn't turn into nagging.
// Category portfolio_sharing: a partner can switch it off for their
// programme, and the candidate can switch it off (8.2).
//
// Not built (blocked): portfolio.views_digest needs view tracking, which is
// out of scope (section 20.7); the recommendation and vouch events and
// ops.abuse_flag wait for Specs 21 and 22.

const DISTINCTION_GAP_DAYS = 30

export type ShareTrigger = 'first' | 'distinction' | 'third'

/** Which prompt, if any, this issuance earns. Pure, for testing. */
export function shareTrigger(args: { issuedCount: number; replaced: boolean; verdictBand: string | null; recentDistinctionPrompt: boolean }): ShareTrigger | null {
  if (!args.replaced && args.issuedCount === 1) return 'first'
  if (!args.replaced && args.issuedCount === 3) return 'third'
  if (args.verdictBand === 'Distinction' && !args.recentDistinctionPrompt) return 'distinction'
  return null
}

export async function notifySharePrompt(args: {
  userId: string
  sessionId: string
  partnerId: string | null
  verdictBand: string | null
  replaced: boolean
}): Promise<void> {
  try {
    const since = new Date(Date.now() - DISTINCTION_GAP_DAYS * 86_400_000).toISOString()
    const [{ count }, { data: portfolio }, { count: recent }] = await Promise.all([
      supabaseServer.from('credential_issuances').select('id', { count: 'exact', head: true }).eq('candidate_user_id', args.userId).eq('status', 'issued'),
      supabaseServer.from('portfolio_profiles').select('slug, is_public').eq('user_id', args.userId).maybeSingle(),
      supabaseServer
        .from('notification_events')
        .select('id', { count: 'exact', head: true })
        .eq('event_key', 'portfolio.share_prompt')
        .eq('subject_type', 'user')
        .eq('subject_id', args.userId)
        .like('dedupe_key', 'portfolio.share_prompt:distinction:%')
        .gte('occurred_at', since),
    ])
    // No portfolio yet: nothing to share.
    const slug = portfolio?.slug as string | undefined
    if (!slug) return
    const trigger = shareTrigger({ issuedCount: count ?? 0, replaced: args.replaced, verdictBand: args.verdictBand, recentDistinctionPrompt: (recent ?? 0) > 0 })
    if (!trigger) return
    const isPublic = portfolio?.is_public === true
    await notify({
      eventKey: 'portfolio.share_prompt',
      recipients: [{ userId: args.userId }],
      partnerId: args.partnerId,
      subject: { type: 'user', id: args.userId },
      payload: { trigger, actionPath: isPublic ? `/portfolio/${slug}` : '/account/settings', isPublic },
      // first and third happen once; a Distinction once per session.
      dedupeKey: trigger === 'distinction' ? `portfolio.share_prompt:distinction:${args.sessionId}` : `portfolio.share_prompt:${trigger}:${args.userId}`,
    })
  } catch (err) {
    console.error('[growth] share prompt failed', err)
  }
}
