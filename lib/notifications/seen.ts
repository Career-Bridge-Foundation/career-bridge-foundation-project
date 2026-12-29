import { supabaseServer } from '@/lib/supabase/server'
import { getEventDef } from './registry'

// Spec 23 AC15: a candidate who is on the results page when evaluation
// finishes gets the in-app item only. Pages call markSubjectSeen() once the
// person has actually seen the thing an event is about. It marks their
// inbox items for that subject read and cancels any email still being held
// for it (events with skipEmailIfSeen). The dispatcher re-checks read state
// before sending, so a held email that has already been claimed is still
// dropped.
//
// Only events the page itself answers are touched: those that hold their
// email for this (skipEmailIfSeen) and simulation.submitted. A credential
// withdrawal about the same session stays unread.

const ALSO_SEEN = new Set(['simulation.submitted'])
const coveredByPage = (eventKey: string) => ALSO_SEEN.has(eventKey) || !!getEventDef(eventKey)?.skipEmailIfSeen

export const SEEN_SUBJECT_TYPES = ['simulation_session', 'debrief'] as const
export type SeenSubjectType = (typeof SEEN_SUBJECT_TYPES)[number]

export async function markSubjectSeen(args: {
  userId: string
  subjectType: SeenSubjectType
  subjectId: string
}): Promise<{ read: number; cancelled: number }> {
  const { data: events, error } = await supabaseServer
    .from('notification_events')
    .select('id, event_key')
    .eq('subject_type', args.subjectType)
    .eq('subject_id', args.subjectId)
  if (error) throw new Error(error.message)
  const ids = (events ?? []).filter((e) => coveredByPage(e.event_key as string)).map((e) => e.id as string)
  if (!ids.length) return { read: 0, cancelled: 0 }

  const now = new Date().toISOString()
  const [readRes, cancelRes] = await Promise.all([
    supabaseServer
      .from('notifications')
      .update({ read_at: now })
      .eq('recipient_user_id', args.userId)
      .in('event_id', ids)
      .is('read_at', null)
      .select('id'),
    supabaseServer
      .from('notification_deliveries')
      .update({ status: 'skipped', last_error: 'seen in app' })
      .eq('recipient_user_id', args.userId)
      .in('event_id', ids)
      .eq('status', 'scheduled')
      .select('id, event_key'),
  ])
  if (readRes.error) throw new Error(readRes.error.message)
  if (cancelRes.error) throw new Error(cancelRes.error.message)

  return { read: readRes.data?.length ?? 0, cancelled: cancelRes.data?.length ?? 0 }
}
