import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth/permissions'
import { AdminError, setPartnerSuspended } from '@/lib/admin/manage'

export const runtime = 'nodejs'

/**
 * POST /api/admin/partners/[partnerId]/access  { action: 'suspend' | 'restore' }
 * Super-admin only. Suspending revokes ALL of the org's access (staff logins,
 * API keys, subdomain branding, pending invites); restoring reverses it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ partnerId: string }> }) {
  let ctx
  try {
    ctx = await requireSuperAdmin()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const { partnerId } = await params
    const body = (await request.json().catch(() => null)) as { action?: string } | null
    if (body?.action !== 'suspend' && body?.action !== 'restore') {
      return NextResponse.json({ error: "action must be 'suspend' or 'restore'" }, { status: 400 })
    }
    const result = await setPartnerSuspended(partnerId, body.action === 'suspend', ctx.userId)
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    if (err instanceof AdminError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[api/admin/partners/access]', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
