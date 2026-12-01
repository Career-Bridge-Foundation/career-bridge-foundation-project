import { NextRequest, NextResponse } from 'next/server'
import { requirePartner } from '@/lib/auth/permissions'
import { revokePartnerInvite, TeamError } from '@/lib/partners/teamMembers'

export const runtime = 'nodejs'

/**
 * DELETE /api/partner/invites/[inviteId] — cancel a pending invite of THIS
 * partner (expires it; status only allows pending|accepted).
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ inviteId: string }> }
) {
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { inviteId } = await params
    await revokePartnerInvite(ctx.partnerId!, inviteId)
    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof TeamError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[partner/invites DELETE]', err)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
