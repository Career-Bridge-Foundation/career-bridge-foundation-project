import { after, NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/permissions'
import {
  AudienceSchema, DraftSchema, audienceCount, changeAnnouncement, createAnnouncement, getAnnouncement,
  listAnnouncements, publishAnnouncement,
} from '@/lib/notifications/announcements'
import { notifyAnnouncementRemoved } from '@/lib/notifications/opsAlerts'
import { supportContact } from '@/lib/notifications/templates/security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Spec 23 section 11 / 16.4: admin announcements.
 * GET    list (platform and partner ones, newest first), or
 *        ?preview=<audience JSON> for the audience count before publishing
 * POST   { ...draft, publish: boolean } create a draft, or publish
 *        (scheduled if it starts later, live now otherwise)
 * PATCH  { id, action: 'update', ...draft } | { id, action: 'publish' |
 *        'end' | 'withdraw' } | { id, action: 'extend', endsAt }
 * A live announcement's inbox items go out after the response; if that
 * fails, the every-minute dispatch sweep finishes the job.
 */
async function admin() {
  try {
    return await requireAdmin()
  } catch {
    return null
  }
}

function publishSoon(id: string) {
  after(() =>
    publishAnnouncement(id).catch((err) => console.error('[admin/announcements] publish failed; the sweep will retry', id, err)),
  )
}

export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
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
    try {
      return NextResponse.json(await audienceCount({ audience: audience.data, partner_id: null }))
    } catch (err) {
      console.error('[admin/announcements] preview failed', err)
      return NextResponse.json({ error: 'could not count the audience' }, { status: 500 })
    }
  }
  try {
    return NextResponse.json({ items: await listAnnouncements({ limit: 100 }) })
  } catch {
    return NextResponse.json({ error: 'could not load announcements' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const ctx = await admin()
  if (!ctx) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const parsed = DraftSchema.safeParse(body ?? {})
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'invalid announcement' }, { status: 400 })

  const res = await createAnnouncement({ input: parsed.data, actor: { userId: ctx.userId, role: ctx.role }, partnerId: null, publish: body?.publish === true })
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  if (res.row.status === 'live') publishSoon(res.row.id)
  return NextResponse.json({ item: res.row }, { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const ctx = await admin()
  if (!ctx) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : null
  const action = body?.action
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  const actor = { userId: ctx.userId, role: ctx.role }

  let res
  if (action === 'update') {
    const parsed = DraftSchema.safeParse(body)
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'invalid announcement' }, { status: 400 })
    res = await changeAnnouncement(id, { action: 'update', input: parsed.data }, actor)
  } else if (action === 'extend') {
    if (typeof body?.endsAt !== 'string') return NextResponse.json({ error: 'endsAt is required' }, { status: 400 })
    res = await changeAnnouncement(id, { action: 'extend', endsAt: body.endsAt }, actor)
  } else if (action === 'publish' || action === 'end' || action === 'withdraw') {
    // Withdrawing a partner's announcement is the admin removal of D6.
    const current = await getAnnouncement(id)
    res = await changeAnnouncement(id, { action }, actor, { asAdminOverPartner: action === 'withdraw' && !!current?.partner_id })
  } else {
    return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  }
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  if (res.row.status === 'live' && !res.row.published_at) publishSoon(res.row.id)
  // D6: the partner is told when an admin removes their announcement.
  if (action === 'withdraw' && res.row.partner_id) {
    await notifyAnnouncementRemoved({ partnerId: res.row.partner_id, title: res.row.title, announcementId: res.row.id, supportEmail: supportContact().email })
  }
  return NextResponse.json({ item: res.row })
}
