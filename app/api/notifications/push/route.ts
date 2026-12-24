import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'
import { pushConfigured, pushPublicKey } from '@/lib/notifications/channels/push'
import { enableDefaultPush, listDevices, registerDevice, removeDevice, touchDevice } from '@/lib/notifications/pushDevices'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Spec 23 Slice 5: this person's push devices.
 * GET     { configured, publicKey, devices }
 * POST    { subscription: { endpoint, keys: { p256dh, auth } }, enableDefaults?, replaces? }
 *         adds this browser after the person said yes. enableDefaults is the
 *         staff prompt's "yes": switches on their role's default push
 *         categories; does nothing for candidates (section 13.4).
 * PATCH   { endpoint } heartbeat: refreshes the device only if it is
 *         already this person's, so it isn't pruned after 90 days.
 * DELETE  { endpoint } or { id }, with reason 'unsubscribed' or 'signed_out'
 */
export async function GET() {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session
  const configured = pushConfigured()
  return NextResponse.json(
    { configured, publicKey: configured ? pushPublicKey() : null, devices: configured ? await listDevices(session.userId) : [] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

const PostSchema = z.object({
  subscription: z.object({
    endpoint: z.string().url().max(1000),
    keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(10).max(100) }),
  }),
  enableDefaults: z.boolean().optional(),
  replaces: z.string().max(1000).nullish(),
})

export async function POST(req: NextRequest) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session
  if (!pushConfigured()) return NextResponse.json({ error: 'push is not set up' }, { status: 503 })
  const parsed = PostSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'invalid subscription' }, { status: 400 })
  const { subscription, enableDefaults, replaces } = parsed.data
  const res = await registerDevice({
    userId: session.userId,
    endpoint: subscription.endpoint,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
    userAgent: req.headers.get('user-agent'),
    replaces,
  })
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 })
  const enabled = enableDefaults ? await enableDefaultPush(session.userId, session.role) : []
  return NextResponse.json({ success: true, isNew: res.isNew, enabledCategories: enabled })
}

export async function PATCH(req: NextRequest) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null
  if (typeof body?.endpoint !== 'string' || body.endpoint.length > 1000) return NextResponse.json({ error: 'endpoint is required' }, { status: 400 })
  const known = await touchDevice(session.userId, body.endpoint)
  return NextResponse.json({ known })
}

const DeleteSchema = z.object({
  endpoint: z.string().max(1000).optional(),
  id: z.string().uuid().optional(),
  reason: z.enum(['unsubscribed', 'signed_out']).default('unsubscribed'),
}).refine((b) => !!b.endpoint || !!b.id, 'endpoint or id is required')

export async function DELETE(req: NextRequest) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session
  const parsed = DeleteSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'endpoint or id is required' }, { status: 400 })
  await removeDevice({ userId: session.userId, ...parsed.data })
  return NextResponse.json({ success: true })
}
