import { after, NextRequest, NextResponse } from 'next/server'
import { requirePartner } from '@/lib/auth/permissions'
import { getPartnerDisciplineRange } from '@/lib/partners/disciplineRange'
import {
  AudienceSchema, DraftSchema, PARTNER_MAX_ACTIVE, PARTNER_ROLES, audienceCount, changeAnnouncement,
  createAnnouncement, getAnnouncement, listAnnouncements, narrowPartnerDraft, partnerActiveCount,
  publishAnnouncement, type AnnouncementRow,
} from '@/lib/notifications/announcements'
import { notifyPartnerAnnouncement } from '@/lib/notifications/opsAlerts'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Spec 23 Slice 4b: announcements written by a partner admin, for their own
 * candidates and mentors only. Same shape as /api/admin/announcements.
 * GET    their programme's announcements, or ?preview=<audience JSON>
 * POST   { ...draft, publish }
 * PATCH  { id, action: 'update' | 'publish' | 'end' | 'withdraw' | 'extend' }
 * Not reviewed first (decision D6): narrowPartnerDraft() limits what can be
 * sent, admins see each one in their inbox, and can remove it.
 */
async function partner() {
  try {
    return await requirePartner()
  } catch {
    return null
  }
}

const reachLabel = (row: AnnouncementRow) =>
  (row.audience.roles ?? PARTNER_ROLES).map((r) => (r === 'candidate' ? 'candidates' : 'mentors')).join(' and ') +
  (row.audience.disciplines?.length ? ` in ${row.audience.disciplines.length} discipline${row.audience.disciplines.length === 1 ? '' : 's'}` : '')

function afterPublishing(row: AnnouncementRow) {
  if (row.status !== 'live' && row.status !== 'scheduled') return
  after(async () => {
    if (row.status === 'live') {
      await publishAnnouncement(row.id).catch((err) => console.error('[partner/announcements] publish failed; the sweep will retry', row.id, err))
    }
    await notifyPartnerAnnouncement({ announcementId: row.id, partnerId: row.partner_id!, title: row.title, status: row.status as 'live' | 'scheduled', startsAt: row.starts_at, reach: reachLabel(row) })
  })
}

export async function GET(req: NextRequest) {
  const ctx = await partner()
  if (!ctx) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const partnerId = ctx.partnerId!
  const preview = req.nextUrl.searchParams.get('preview')
  if (preview !== null) {
    let raw: unknown
    try {
      raw = JSON.parse(preview)
    } catch {
      return NextResponse.json({ error: 'invalid audience' }, { status: 400 })
    }
    const audience = AudienceSchema.safeParse(raw)
    if (!audience.success) return NextResponse.json({ error: audience.error.issues[0]?.message ?? 'invalid audience' }, { status: 400 })
    const roles = audience.data.roles?.length ? audience.data.roles.filter((r) => PARTNER_ROLES.includes(r)) : PARTNER_ROLES
    try {
      return NextResponse.json(await audienceCount({ audience: { ...audience.data, roles, partner_ids: undefined }, partner_id: partnerId }))
    } catch (err) {
      console.error('[partner/announcements] preview failed', err)
      return NextResponse.json({ error: 'could not count the audience' }, { status: 500 })
    }
  }
  try {
    return NextResponse.json({ items: await listAnnouncements({ partnerId, limit: 50 }) })
  } catch {
    return NextResponse.json({ error: 'could not load announcements' }, { status: 500 })
  }
}

async function narrowed(body: unknown, partnerId: string) {
  const parsed = DraftSchema.safeParse(body ?? {})
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'invalid announcement' }
  const range = await getPartnerDisciplineRange(partnerId)
  return narrowPartnerDraft(parsed.data, range)
}

export async function POST(req: NextRequest) {
  const ctx = await partner()
  if (!ctx) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const partnerId = ctx.partnerId!
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const n = await narrowed(body, partnerId)
  if (!n.ok) return NextResponse.json({ error: n.error }, { status: 400 })
  const publish = body?.publish === true
  if (publish && (await partnerActiveCount(partnerId)) >= PARTNER_MAX_ACTIVE) {
    return NextResponse.json({ error: `you can have up to ${PARTNER_MAX_ACTIVE} scheduled or live announcements at once. End one first` }, { status: 409 })
  }
  const res = await createAnnouncement({ input: n.input, actor: { userId: ctx.userId, role: ctx.role }, partnerId, publish })
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  afterPublishing(res.row)
  return NextResponse.json({ item: res.row }, { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const ctx = await partner()
  if (!ctx) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const partnerId = ctx.partnerId!
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : null
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  // Only their own: anything else looks like it doesn't exist.
  const current = await getAnnouncement(id)
  if (!current || current.partner_id !== partnerId) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const actor = { userId: ctx.userId, role: ctx.role }

  let res
  switch (body?.action) {
    case 'update': {
      const n = await narrowed(body, partnerId)
      if (!n.ok) return NextResponse.json({ error: n.error }, { status: 400 })
      res = await changeAnnouncement(id, { action: 'update', input: n.input }, actor)
      break
    }
    case 'publish':
      if ((await partnerActiveCount(partnerId, id)) >= PARTNER_MAX_ACTIVE) {
        return NextResponse.json({ error: `you can have up to ${PARTNER_MAX_ACTIVE} scheduled or live announcements at once. End one first` }, { status: 409 })
      }
      res = await changeAnnouncement(id, { action: 'publish' }, actor)
      break
    case 'extend':
      if (typeof body.endsAt !== 'string') return NextResponse.json({ error: 'endsAt is required' }, { status: 400 })
      res = await changeAnnouncement(id, { action: 'extend', endsAt: body.endsAt }, actor)
      break
    case 'end':
    case 'withdraw':
      res = await changeAnnouncement(id, { action: body.action }, actor)
      break
    default:
      return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  }
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  if (body?.action === 'publish') afterPublishing(res.row)
  return NextResponse.json({ item: res.row })
}
