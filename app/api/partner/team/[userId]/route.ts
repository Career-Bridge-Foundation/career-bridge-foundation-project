import { NextRequest, NextResponse } from 'next/server'
import { requirePartner } from '@/lib/auth/permissions'
import { removePartnerTeamMember, TeamError } from '@/lib/partners/teamMembers'

export const runtime = 'nodejs'

/**
 * DELETE /api/partner/team/[userId] — a partner-admin removes a sub-admin or
 * mentor from THEIR OWN org. The member keeps their account as a candidate.
 * partner_id is FORCED from ctx; see lib/partners/teamMembers.ts.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { userId } = await params
    const result = await removePartnerTeamMember({
      partnerId: ctx.partnerId!,
      actorUserId: ctx.userId,
      targetUserId: userId,
    })
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    if (err instanceof TeamError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[partner/team DELETE]', err)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
