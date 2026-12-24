import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePartner } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { PARTNER_SWITCHABLE } from '@/lib/notifications/preferences'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET / PUT /api/partner/notification-settings — Spec 23 section 8.2.
 * A partner admin, for their own programme only, can:
 *   - switch off reminders and portfolio sharing (never mandatory categories)
 *   - pick a reminder preset (standard, light, off)
 *   - set allocation alert thresholds
 *   - nominate which of their partner admins receive programme operations email
 * Partners never see individual candidates' choices.
 */
const DEFAULTS = {
  disabled_categories: [] as string[],
  reminder_preset: 'standard',
  allocation_thresholds: [20, 10],
  ops_recipient_user_ids: [] as string[],
}

async function partnerAdminIds(partnerId: string): Promise<string[]> {
  const { data } = await supabaseServer.from('user_roles').select('user_id').eq('role', 'partner').eq('partner_id', partnerId)
  return (data ?? []).map((r) => r.user_id as string)
}

export async function GET() {
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { data } = await supabaseServer
    .from('partner_notification_settings')
    .select('disabled_categories, reminder_preset, allocation_thresholds, ops_recipient_user_ids, updated_at')
    .eq('partner_id', ctx.partnerId!)
    .maybeSingle()
  return NextResponse.json({ settings: data ?? DEFAULTS, switchableCategories: PARTNER_SWITCHABLE })
}

const PutSchema = z.object({
  disabled_categories: z.array(z.string()).max(10).optional(),
  reminder_preset: z.enum(['standard', 'light', 'off']).optional(),
  allocation_thresholds: z.array(z.number().int().min(1).max(99)).max(5).optional(),
  ops_recipient_user_ids: z.array(z.string().uuid()).max(50).optional(),
})

export async function PUT(req: NextRequest) {
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const partnerId = ctx.partnerId!

  const parsed = PutSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation failed', details: parsed.error.flatten() }, { status: 400 })
  }
  const body = parsed.data

  if (body.disabled_categories?.some((c) => !(PARTNER_SWITCHABLE as string[]).includes(c))) {
    return NextResponse.json({ error: `only ${PARTNER_SWITCHABLE.join(' and ')} can be switched off` }, { status: 400 })
  }
  if (body.ops_recipient_user_ids?.length) {
    const admins = new Set(await partnerAdminIds(partnerId))
    if (body.ops_recipient_user_ids.some((id) => !admins.has(id))) {
      return NextResponse.json({ error: 'recipients must be admins of your programme' }, { status: 400 })
    }
  }

  const { data: existing } = await supabaseServer
    .from('partner_notification_settings')
    .select('disabled_categories, reminder_preset, allocation_thresholds, ops_recipient_user_ids')
    .eq('partner_id', partnerId)
    .maybeSingle()

  const row = {
    partner_id: partnerId,
    ...DEFAULTS,
    ...(existing ?? {}),
    ...(body.disabled_categories ? { disabled_categories: [...new Set(body.disabled_categories)] } : {}),
    ...(body.reminder_preset ? { reminder_preset: body.reminder_preset } : {}),
    ...(body.allocation_thresholds ? { allocation_thresholds: [...new Set(body.allocation_thresholds)].sort((a, b) => b - a) } : {}),
    ...(body.ops_recipient_user_ids ? { ops_recipient_user_ids: [...new Set(body.ops_recipient_user_ids)] } : {}),
    updated_at: new Date().toISOString(),
  }

  const { error } = await supabaseServer.from('partner_notification_settings').upsert(row, { onConflict: 'partner_id' })
  if (error) {
    console.error('[partner/notification-settings]', error.message)
    return NextResponse.json({ error: 'could not save settings' }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
