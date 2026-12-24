import { NextRequest, NextResponse } from 'next/server'
import { requirePartner } from '@/lib/auth/permissions'
import { removePartnerTeamMember, TeamError } from '@/lib/partners/teamMembers'
import { supabaseServer } from '@/lib/supabase/server'
import { notify } from '@/lib/notifications'
import { memberDisplayName, notifyPartnerTeamChange, teamRoleLabel } from '@/lib/notifications/lifecycle'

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
    // Name first: the user_roles row (and its email) is gone after removal.
    const { data: roleRow } = await supabaseServer
      .from('user_roles')
      .select('email')
      .eq('user_id', userId)
      .eq('partner_id', ctx.partnerId!)
      .maybeSingle()
    const memberName = await memberDisplayName(userId, (roleRow?.email as string | null) ?? null)

    const result = await removePartnerTeamMember({
      partnerId: ctx.partnerId!,
      actorUserId: ctx.userId,
      targetUserId: userId,
    })

    // Spec 23: tell the other admins (in-app) and the person removed (email:
    // they may no longer reach an inbox for this programme). Never throws.
    const changeId = `${ctx.partnerId}:${userId}:${new Date().toISOString()}`
    await Promise.all([
      notifyPartnerTeamChange({
        eventKey: 'partner.team_member_removed',
        partnerId: ctx.partnerId!,
        memberUserId: userId,
        memberName,
        role: result.role,
        actorUserId: ctx.userId,
        changeId,
      }),
      notify({
        eventKey: 'access.removed_from_team',
        recipients: [{ userId }],
        partnerId: ctx.partnerId!,
        actorUserId: ctx.userId,
        subject: { type: 'user', id: userId },
        payload: { roleLabel: teamRoleLabel(result.role) },
        dedupeKey: `access.removed_from_team:${changeId}`,
      }),
    ])

    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    if (err instanceof TeamError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[partner/team DELETE]', err)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
