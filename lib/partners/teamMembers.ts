import 'server-only'
import { supabaseServer } from '@/lib/supabase/server'

/**
 * Partner team management: list sub-admins and remove team members
 * (sub-admins or mentors) from the caller's own org.
 *
 * NOT ATOMIC: removal touches several tables plus Supabase Auth metadata and
 * supabase-js has no cross-table transaction. Steps run in dependency order
 * (grants → role → auth metadata → invites), each failure is collected and
 * returned, and every step is idempotent so retrying the same removal is safe.
 *
 * Scoping: `partnerId` is ALWAYS the authenticated partner's own id
 * (requirePartner()), never user input.
 */

export type PartnerSubadmin = {
  userId: string
  email: string | null
  grantedAt: string | null
}

export async function getPartnerSubadmins(partnerId: string): Promise<PartnerSubadmin[]> {
  const { data, error } = await supabaseServer
    .from('user_roles')
    .select('user_id, email, created_at')
    .eq('role', 'partner')
    .eq('partner_id', partnerId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []).map((r) => ({
    userId: r.user_id as string,
    email: (r.email as string | null) ?? null,
    grantedAt: (r.created_at as string | null) ?? null,
  }))
}

export class TeamError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

/**
 * Remove a sub-admin or mentor from this partner. They keep their account
 * and become an ordinary candidate (no user_roles row), matching how a
 * super-admin demotes staff in lib/admin/manage.ts.
 */
export async function removePartnerTeamMember(params: {
  partnerId: string
  actorUserId: string
  targetUserId: string
}): Promise<{ role: 'partner' | 'mentor'; failures: string[] }> {
  const { partnerId, actorUserId, targetUserId } = params

  if (targetUserId === actorUserId) {
    throw new TeamError('You cannot remove yourself from your organisation', 400)
  }

  // ISOLATION: the target must be a partner/mentor of THIS partner. Anything
  // else reads as not-found so other orgs' members aren't leaked.
  const { data: row, error: rowErr } = await supabaseServer
    .from('user_roles')
    .select('role, email')
    .eq('user_id', targetUserId)
    .eq('partner_id', partnerId)
    .maybeSingle()
  if (rowErr) throw new TeamError(rowErr.message, 500)
  const role = row?.role as string | undefined
  if (role !== 'partner' && role !== 'mentor') {
    throw new TeamError('No team member with that id in your organisation', 404)
  }

  const failures: string[] = []
  const now = new Date().toISOString()

  // 1. Mentor grants (soft-revoke, same convention as the per-item routes).
  if (role === 'mentor') {
    const { error: dErr } = await supabaseServer
      .from('mentor_disciplines')
      .update({ revoked_at: now })
      .eq('mentor_user_id', targetUserId)
      .eq('partner_id', partnerId)
      .is('revoked_at', null)
    if (dErr) failures.push(`mentor disciplines: ${dErr.message}`)

    const { error: cErr } = await supabaseServer
      .from('mentor_candidates')
      .update({ revoked_at: now })
      .eq('mentor_user_id', targetUserId)
      .eq('partner_id', partnerId)
      .is('revoked_at', null)
    if (cErr) failures.push(`mentor assignments: ${cErr.message}`)
  }

  // 2. The role itself. Scoped by partner_id in the WHERE (defence in depth).
  //    Failing here means they still have access, so it's fatal.
  const { error: delErr } = await supabaseServer
    .from('user_roles')
    .delete()
    .eq('user_id', targetUserId)
    .eq('partner_id', partnerId)
  if (delErr) throw new TeamError(`Couldn't remove access: ${delErr.message}`, 500)

  // 3. app_metadata.user_role takes precedence over user_roles in
  //    getCurrentUserRole — clear it so the removal applies on their next request.
  const { data: authData } = await supabaseServer.auth.admin.getUserById(targetUserId)
  if (authData?.user) {
    const { error: metaErr } = await supabaseServer.auth.admin.updateUserById(targetUserId, {
      app_metadata: {
        ...(authData.user.app_metadata ?? {}),
        user_role: null,
        partner_id: null,
        permissions: null,
      },
    })
    if (metaErr) failures.push(`session role: ${metaErr.message}`)
  }

  // 4. Expire any pending invites to them so an old link can't re-add them.
  const email = (row?.email as string | null) ?? authData?.user?.email ?? null
  if (email) {
    const { error: invErr } = await supabaseServer
      .from('partner_invites')
      .update({ expires_at: now })
      .eq('partner_id', partnerId)
      .eq('status', 'pending')
      .ilike('invited_email', email)
    if (invErr) failures.push(`pending invites: ${invErr.message}`)
  }

  return { role, failures }
}

/** Cancel a pending invite of this partner (status only allows pending|accepted — expire it). */
export async function revokePartnerInvite(partnerId: string, inviteId: string): Promise<void> {
  const { data, error } = await supabaseServer
    .from('partner_invites')
    .update({ expires_at: new Date().toISOString() })
    .eq('id', inviteId)
    .eq('partner_id', partnerId)
    .eq('status', 'pending')
    .select('id')
  if (error) throw new TeamError(error.message, 500)
  if (!data?.length) throw new TeamError('No pending invite with that id in your organisation', 404)
}
