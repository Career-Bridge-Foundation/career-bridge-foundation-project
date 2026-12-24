import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentUserRole, type RoleContext } from '@/lib/auth/permissions'

// Shared auth for the signed-in notification routes. Reads and writes to the
// inbox go through the user's own RLS client, so Postgres row-level security
// is what keeps one person out of another's rows (AC11).

export type NotificationSession = {
  supabase: Awaited<ReturnType<typeof createClient>>
  userId: string
  email: string
  role: string
  /** Partner whose settings apply: staff role row, else signup metadata. */
  partnerId: string | null
}

export async function requireNotificationSession(): Promise<NotificationSession | NextResponse> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const ctx: RoleContext | null = await getCurrentUserRole()
  if (!ctx) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const metaPartner = (user.user_metadata as { partner_id?: unknown } | undefined)?.partner_id
  return {
    supabase,
    userId: user.id,
    email: user.email ?? '',
    role: ctx.role,
    partnerId: ctx.partnerId ?? (typeof metaPartner === 'string' ? metaPartner : null),
  }
}

export function isResponse(v: unknown): v is NextResponse {
  return v instanceof NextResponse
}
