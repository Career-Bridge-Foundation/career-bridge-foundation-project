import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseServer } from '@/lib/supabase/server'
import { getPreferenceMatrix, savePreferences } from '@/lib/notifications/preferences'
import { isResponse, requireNotificationSession } from '@/lib/notifications/session'
import { pushConfigured } from '@/lib/notifications/channels/push'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/notifications/preferences — the preference centre (Spec 23 8.1):
 * one row per category the user's role can receive, one cell per channel.
 *
 * PUT /api/notifications/preferences — { updates: [{ category, channel,
 * enabled, digest? }], timezone? }. Mandatory cells are refused with 400,
 * so the API can't switch them off either (AC13).
 */
export async function GET() {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session

  const [rows, { data: profile }] = await Promise.all([
    getPreferenceMatrix({
      userId: session.userId,
      role: session.role,
      partnerId: session.partnerId,
      // The push column shows once push is set up (VAPID keys). Each cell is
      // off until the person turns it on (13.4).
      includePush: pushConfigured(),
    }),
    supabaseServer.from('profiles').select('timezone').eq('id', session.userId).maybeSingle(),
  ])

  return NextResponse.json({ rows, timezone: (profile?.timezone as string | null) ?? null, role: session.role })
}

const UpdateSchema = z.object({
  updates: z
    .array(
      z.object({
        category: z.string().min(1).max(64),
        channel: z.enum(['in_app', 'email', 'push']),
        enabled: z.boolean(),
        digest: z.enum(['immediate', 'daily', 'weekly', 'off']).optional(),
      }),
    )
    .max(100)
    .default([]),
  timezone: z.string().min(1).max(64).optional(),
})

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export async function PUT(req: NextRequest) {
  const session = await requireNotificationSession()
  if (isResponse(session)) return session

  let json: unknown
  try {
    json = await req.json()
  } catch {
    return NextResponse.json({ error: 'invalid JSON body' }, { status: 400 })
  }
  const parsed = UpdateSchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation failed', details: parsed.error.flatten() }, { status: 400 })
  }
  const { updates, timezone } = parsed.data

  if (timezone !== undefined && !isValidTimeZone(timezone)) {
    return NextResponse.json({ error: 'unknown timezone' }, { status: 400 })
  }

  const saved = await savePreferences({ userId: session.userId, role: session.role, updates })
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: 400 })

  if (timezone !== undefined) {
    const { error } = await supabaseServer
      .from('profiles')
      .upsert({ id: session.userId, timezone, updated_at: new Date().toISOString() }, { onConflict: 'id' })
    if (error) {
      console.error('[notifications/preferences] timezone save failed', error.message)
      return NextResponse.json({ error: 'preferences saved, but the timezone could not be saved' }, { status: 500 })
    }
  }

  return NextResponse.json({ success: true })
}
