import { NextRequest, NextResponse } from 'next/server'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'
import { markSubjectSeen, SEEN_SUBJECT_TYPES, type SeenSubjectType } from '@/lib/notifications/seen'

export const runtime = 'nodejs'

/**
 * POST /api/notifications/seen  { subjectType, subjectId }
 * Called by the results page and the debrief modal once the person has
 * seen what an event is about (AC15). Only ever touches the caller's own
 * notifications and deliveries.
 */
export async function POST(req: NextRequest) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session

  const body = (await req.json().catch(() => null)) as { subjectType?: unknown; subjectId?: unknown } | null
  const subjectType = body?.subjectType
  const subjectId = body?.subjectId
  if (typeof subjectType !== 'string' || !(SEEN_SUBJECT_TYPES as readonly string[]).includes(subjectType)) {
    return NextResponse.json({ error: 'unknown subjectType' }, { status: 400 })
  }
  if (typeof subjectId !== 'string' || !/^[0-9a-f-]{36}$/i.test(subjectId)) {
    return NextResponse.json({ error: 'invalid subjectId' }, { status: 400 })
  }

  try {
    const result = await markSubjectSeen({ userId: session.userId, subjectType: subjectType as SeenSubjectType, subjectId })
    return NextResponse.json(result)
  } catch (err) {
    console.error('[notifications/seen]', err)
    return NextResponse.json({ error: 'could not update' }, { status: 500 })
  }
}
