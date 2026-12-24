import 'server-only'
import { supabaseServer } from '@/lib/supabase/server'
import type { RoleContext, UserRole } from '@/lib/auth/permissions'
import { defaultPermissionsFor } from '@/lib/auth/permissions'
import { notifyAccountDeleted, notifyEmailChanged, notifyRoleChanged } from '@/lib/notifications/security'
import { notifyPartnerSuspension, notifyUserSuspension } from '@/lib/notifications/system'

/**
 * Admin user + partner management.
 *
 * NOT ATOMIC: these operations span Supabase Auth and several Postgres tables,
 * and supabase-js has no cross-table transaction. Each step runs in dependency
 * order (children before parents) and every step's failure is collected and
 * returned rather than swallowed, so the admin sees exactly what didn't
 * happen and a retry of the same action is meaningful (every step is
 * idempotent: deletes of already-deleted rows and repeated bans are no-ops).
 */

export const ASSIGNABLE_ROLES: UserRole[] = [
  'candidate', 'admin', 'super_admin', 'reviewer', 'content_developer', 'partner', 'mentor',
]

// "Forever" for Supabase's ban_duration (100 years).
const BAN_FOREVER = '876000h'

export class AdminError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

/** Who may act on whom. Throws AdminError with a user-facing message. */
export async function assertCanManageUser(actor: RoleContext, targetUserId: string) {
  if (actor.role !== 'super_admin' && !actor.permissions.canManageUsers) {
    throw new AdminError('You do not have permission to manage users', 403)
  }
  if (actor.userId === targetUserId) {
    throw new AdminError('You cannot change your own access from here', 403)
  }
  const { data } = await supabaseServer.from('user_roles').select('role').eq('user_id', targetUserId).maybeSingle()
  const targetRole = (data?.role as UserRole | undefined) ?? 'candidate'
  if (targetRole === 'super_admin' && actor.role !== 'super_admin') {
    throw new AdminError('Only a super admin can manage another super admin', 403)
  }
  return targetRole
}

async function superAdminCount(): Promise<number> {
  const { count } = await supabaseServer
    .from('user_roles').select('user_id', { count: 'exact', head: true }).eq('role', 'super_admin')
  return count ?? 0
}

export type UserUpdate = {
  fullName?: string
  email?: string
  role?: UserRole
  partnerId?: string | null
}

export async function updateUser(actor: RoleContext, userId: string, input: UserUpdate) {
  const currentRole = await assertCanManageUser(actor, userId)
  const { data: authData, error: getErr } = await supabaseServer.auth.admin.getUserById(userId)
  if (getErr || !authData.user) throw new AdminError('User not found', 404)
  const authUser = authData.user

  // ── Profile name ──
  if (input.fullName !== undefined) {
    const fullName = input.fullName.trim().slice(0, 200)
    const { error } = await supabaseServer
      .from('profiles').upsert({ id: userId, full_name: fullName || null }, { onConflict: 'id' })
    if (error) throw new AdminError(`Couldn't update name: ${error.message}`, 500)
    await supabaseServer.auth.admin.updateUserById(userId, {
      user_metadata: { ...(authUser.user_metadata ?? {}), full_name: fullName || null },
    })
  }

  // ── Email ──
  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AdminError('Enter a valid email address')
    if (email !== (authUser.email ?? '').toLowerCase()) {
      const { error } = await supabaseServer.auth.admin.updateUserById(userId, { email, email_confirm: true })
      if (error) throw new AdminError(`Couldn't update email: ${error.message}`, 400)
      await supabaseServer.from('user_roles').update({ email }).eq('user_id', userId)
      // AC24: admin changes skip confirmation, so this notice to both the
      // old and the new address is the only control on this path.
      await notifyEmailChanged({ userId, oldEmail: authUser.email ?? '', newEmail: email, byAdmin: true, actorUserId: actor.userId })
    }
  }

  // ── Role / partner link ──
  if (input.role !== undefined || input.partnerId !== undefined) {
    const role = input.role ?? currentRole
    if (!ASSIGNABLE_ROLES.includes(role)) throw new AdminError('Unknown role')
    if (role === 'super_admin' && actor.role !== 'super_admin') {
      throw new AdminError('Only a super admin can grant super admin', 403)
    }
    if (currentRole === 'super_admin' && role !== 'super_admin' && (await superAdminCount()) <= 1) {
      throw new AdminError('You cannot demote the last super admin')
    }
    const needsPartner = role === 'partner' || role === 'mentor'
    const partnerId = needsPartner ? (input.partnerId ?? null) : null
    if (needsPartner && !partnerId) throw new AdminError('Pick the partner organisation this user belongs to')
    if (partnerId) {
      const { data: p } = await supabaseServer.from('partners').select('id').eq('id', partnerId).maybeSingle()
      if (!p) throw new AdminError('Partner not found', 404)
    }

    if (role === 'candidate') {
      // Candidates have no user_roles row — that's how the rest of the app reads them.
      const { error } = await supabaseServer.from('user_roles').delete().eq('user_id', userId)
      if (error) throw new AdminError(`Couldn't change role: ${error.message}`, 500)
    } else {
      const { error } = await supabaseServer.from('user_roles').upsert({
        user_id: userId,
        email: input.email?.trim().toLowerCase() ?? authUser.email,
        role,
        partner_id: partnerId,
        permissions: defaultPermissionsFor(role),
        granted_by: actor.userId,
      }, { onConflict: 'user_id' })
      if (error) throw new AdminError(`Couldn't change role: ${error.message}`, 500)
    }
    if (role !== 'reviewer') {
      await supabaseServer.from('reviewer_disciplines').delete().eq('reviewer_id', userId)
      await supabaseServer.from('reviewer_assignments').delete().eq('reviewer_id', userId)
    }
    // app_metadata.user_role takes precedence over user_roles in
    // getCurrentUserRole/middleware — clear it so the table is the single
    // source of truth and the new role applies on the user's next request.
    await supabaseServer.auth.admin.updateUserById(userId, {
      app_metadata: { ...(authUser.app_metadata ?? {}), user_role: null, permissions: null, partner_id: null },
    })
    await notifyRoleChanged({ userId, fromRole: currentRole, toRole: role, actorUserId: actor.userId })
  }
}

export async function setUserSuspended(actor: RoleContext, userId: string, suspended: boolean) {
  await assertCanManageUser(actor, userId)
  const { data } = await supabaseServer.auth.admin.getUserById(userId)
  if (!data.user) throw new AdminError('User not found', 404)
  const { error } = await supabaseServer.auth.admin.updateUserById(userId, {
    ban_duration: suspended ? BAN_FOREVER : 'none',
    app_metadata: {
      ...(data.user.app_metadata ?? {}),
      suspended_by_admin: suspended || null,
      // A manual restore also clears any partner-level suspension marker.
      ...(suspended ? {} : { suspended_via_partner: null }),
    },
  })
  if (error) throw new AdminError(`Couldn't update access: ${error.message}`, 500)
  // Spec 23: access.account_suspended (email only: in-app is unreachable
  // while banned) or account_restored, plus the admin record.
  await notifyUserSuspension({ userId, suspended, actorUserId: actor.userId })
}

export async function deleteUser(actor: RoleContext, userId: string) {
  const role = await assertCanManageUser(actor, userId)
  if (role === 'super_admin' && (await superAdminCount()) <= 1) {
    throw new AdminError('You cannot delete the last super admin')
  }
  // Audit columns that point at auth.users without ON DELETE — clear them so
  // they don't block the delete. Everything the user owns cascades.
  const nullOut: [string, string][] = [
    ['simulations', 'certified_by'],
    ['user_roles', 'granted_by'],
    ['partners', 'approved_by'],
    ['candidate_entitlements', 'revoked_by'],
    ['partner_tokens', 'revoked_by'],
  ]
  for (const [table, col] of nullOut) {
    await supabaseServer.from(table).update({ [col]: null }).eq(col, userId)
  }
  await supabaseServer.from('reviewer_disciplines').delete().eq('reviewer_id', userId)
  await supabaseServer.from('reviewer_assignments').delete().eq('reviewer_id', userId)
  await supabaseServer.from('user_roles').delete().eq('user_id', userId)

  // Spec 23 7.6: sent before deletion completes, while the address is known.
  // If the delete then fails the person has been told too early; the admin
  // sees the error and a retry is deduped, so they aren't told twice.
  const { data: doomed } = await supabaseServer.auth.admin.getUserById(userId)
  await notifyAccountDeleted({ userId, email: doomed?.user?.email, actorUserId: actor.userId })

  const { error } = await supabaseServer.auth.admin.deleteUser(userId)
  if (error) {
    throw new AdminError(
      `Couldn't delete this account (${error.message}). It is still referenced by other records — suspend it instead to remove all access.`,
      409,
    )
  }
}

// ── Partners ─────────────────────────────────────────────────────────────────

async function partnerStaffIds(partnerId: string): Promise<string[]> {
  const { data } = await supabaseServer
    .from('user_roles').select('user_id, role').eq('partner_id', partnerId)
  return (data ?? []).filter(r => r.role === 'partner' || r.role === 'mentor').map(r => r.user_id as string)
}

/**
 * Suspend = revoke all access, reversibly:
 *  - partners.status → 'suspended' (stops subdomain branding via the
 *    partner_public_branding view, API keys via /api/partners/tokens, and
 *    requirePartner/requireMentor)
 *  - every partner/mentor user of the org is banned (marked so restore only
 *    lifts bans this action placed)
 *  - pending invites are expired so nobody new can join
 */
export async function setPartnerSuspended(partnerId: string, suspended: boolean, actorUserId: string | null = null) {
  const failures: string[] = []
  const { data: partner } = await supabaseServer.from('partners').select('id, status').eq('id', partnerId).maybeSingle()
  if (!partner) throw new AdminError('Partner not found', 404)

  const { error: statusErr } = await supabaseServer
    .from('partners').update({ status: suspended ? 'suspended' : 'approved' }).eq('id', partnerId)
  if (statusErr) throw new AdminError(`Couldn't update partner status: ${statusErr.message}`, 500)

  let affected = 0
  const affectedIds: string[] = []
  for (const uid of await partnerStaffIds(partnerId)) {
    const { data } = await supabaseServer.auth.admin.getUserById(uid)
    if (!data.user) continue
    const meta = (data.user.app_metadata ?? {}) as { suspended_by_admin?: boolean; suspended_via_partner?: string | null }
    if (!suspended && (meta.suspended_via_partner !== partnerId || meta.suspended_by_admin)) continue
    const { error } = await supabaseServer.auth.admin.updateUserById(uid, {
      ban_duration: suspended ? BAN_FOREVER : 'none',
      app_metadata: { ...meta, suspended_via_partner: suspended ? partnerId : null },
    })
    if (error) failures.push(`${data.user.email}: ${error.message}`)
    else {
      affected++
      affectedIds.push(uid)
    }
  }

  if (suspended) {
    // status only allows pending|accepted — 'expired' is derived from expires_at.
    const { error } = await supabaseServer
      .from('partner_invites').update({ expires_at: new Date().toISOString() }).eq('partner_id', partnerId).eq('status', 'pending')
    if (error) failures.push(`pending invites: ${error.message}`)
  }
  // Spec 23: partner.suspended / restored to the contact and partner admins,
  // the account notice to mentors, the record to admins. Only people whose
  // ban this action placed or lifted.
  await notifyPartnerSuspension({ partnerId, suspended, actorUserId, affectedUserIds: affectedIds })
  return { affectedUsers: affected, failures }
}

/** Records that are candidate/financial history, not partner configuration. */
export async function partnerHistoryCounts(partnerId: string) {
  const count = async (table: string, col = 'partner_id') => {
    const { count, error } = await supabaseServer
      .from(table).select('*', { count: 'exact', head: true }).eq(col, partnerId)
    return error ? 0 : count ?? 0
  }
  const [entitlements, ledger, transactions, acceptances, accessLog] = await Promise.all([
    count('candidate_entitlements', 'granted_by_partner'),
    count('credit_ledger'),
    count('pack_transactions'),
    count('candidate_terms_acceptances'),
    count('partner_candidate_access_log'),
  ])
  return { entitlements, ledger, transactions, acceptances, accessLog }
}

/**
 * Permanently delete a partner org.
 *
 * Without `purgeHistory`, refuses (409) if the partner has any candidate or
 * financial history — suspend is the right tool there. With it, that history
 * is deleted too (candidate entitlements, credits, transactions, terms
 * acceptances). Candidate ACCOUNTS are never deleted: they keep their
 * portfolio, results and credentials; partner links are just cleared.
 * Partner/mentor staff are demoted to candidate and their partner-level
 * ban (if any) lifted.
 */
export async function deletePartner(partnerId: string, purgeHistory: boolean) {
  const { data: partner } = await supabaseServer.from('partners').select('id, name').eq('id', partnerId).maybeSingle()
  if (!partner) throw new AdminError('Partner not found', 404)

  const history = await partnerHistoryCounts(partnerId)
  const historyTotal = Object.values(history).reduce((a, b) => a + b, 0)
  if (historyTotal > 0 && !purgeHistory) {
    throw new AdminError(
      `${partner.name} has candidate or financial history (${history.entitlements} entitlements, ${history.ledger} credit entries, ${history.transactions} payments). Suspend the partner to revoke all access while keeping the record, or delete with history.`,
      409,
    )
  }

  const failures: string[] = []
  const run = async (label: string, op: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await op
    if (error) failures.push(`${label}: ${error.message}`)
  }

  // Staff: demote to candidate, lift partner-level ban.
  for (const uid of await partnerStaffIds(partnerId)) {
    const { data } = await supabaseServer.auth.admin.getUserById(uid)
    if (data.user) {
      const meta = (data.user.app_metadata ?? {}) as { suspended_by_admin?: boolean; suspended_via_partner?: string | null }
      await supabaseServer.auth.admin.updateUserById(uid, {
        ...(meta.suspended_via_partner === partnerId && !meta.suspended_by_admin ? { ban_duration: 'none' } : {}),
        app_metadata: { ...meta, suspended_via_partner: null, user_role: null, partner_id: null, permissions: null },
      })
    }
    await run('staff role', supabaseServer.from('user_roles').delete().eq('user_id', uid))
  }
  await run('user_roles link', supabaseServer.from('user_roles').update({ partner_id: null }).eq('partner_id', partnerId))

  const { data: codes } = await supabaseServer.from('sponsor_codes').select('id').eq('partner_id', partnerId)
  const codeIds = (codes ?? []).map(c => c.id as string)
  const { data: ledgerRows } = await supabaseServer.from('credit_ledger').select('id').eq('partner_id', partnerId)
  const ledgerIds = (ledgerRows ?? []).map(l => l.id as string)

  if (ledgerIds.length) {
    await run('activations→ledger', supabaseServer.from('simulation_activations').update({ credit_ledger_id: null }).in('credit_ledger_id', ledgerIds))
  }
  if (codeIds.length) {
    await run('code redemptions', supabaseServer.from('code_redemptions').delete().in('code_id', codeIds))
    await run('ledger (codes)', supabaseServer.from('credit_ledger').delete().in('source_code_id', codeIds))
  }
  await run('credit ledger', supabaseServer.from('credit_ledger').delete().eq('partner_id', partnerId))
  await run('pack transactions', supabaseServer.from('pack_transactions').delete().eq('partner_id', partnerId))
  await run('entitlements', supabaseServer.from('candidate_entitlements').delete().eq('granted_by_partner', partnerId))
  await run('terms acceptances', supabaseServer.from('candidate_terms_acceptances').delete().eq('partner_id', partnerId))
  await run('access log', supabaseServer.from('partner_candidate_access_log').delete().eq('partner_id', partnerId))
  await run('credentials link', supabaseServer.from('credential_issuances').update({ partner_id: null }).eq('partner_id', partnerId))
  await run('portfolio link', supabaseServer.from('portfolio_profiles').update({ provisioned_by_partner: null }).eq('provisioned_by_partner', partnerId))
  await run('coaches link', supabaseServer.from('coaches').update({ partner_id: null }).eq('partner_id', partnerId))

  for (const table of [
    'mentor_candidates', 'mentor_disciplines', 'partner_tokens', 'sponsor_codes', 'cohorts',
    'partner_allocations', 'partner_stripe_config', 'partner_pack_prices', 'partner_api_keys',
    'partner_invites', 'partner_disciplines', 'terms_documents',
  ]) {
    await run(table, supabaseServer.from(table).delete().eq('partner_id', partnerId))
  }

  const { error } = await supabaseServer.from('partners').delete().eq('id', partnerId)
  // A delete that matches nothing is not an error in PostgREST — confirm the
  // row is really gone before reporting success.
  const { data: still } = error
    ? { data: null }
    : await supabaseServer.from('partners').select('id').eq('id', partnerId).maybeSingle()
  if (error || still) {
    throw new AdminError(
      `Partner not deleted (${error?.message ?? 'the row is still present'}). ${failures.length ? 'Earlier steps failed: ' + failures.join('; ') + '.' : ''} It's safe to retry.`,
      500,
    )
  }
  return { failures }
}
