import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient, supabaseServer } from '@/lib/supabase/server'
import { hashInviteToken } from '@/lib/partners/inviteToken'
import { isCrossOrgHijack } from '@/lib/auth/assertNoCrossOrgHijack'
import { elevateUser } from '@/lib/auth/elevateUser'
import { defaultPermissionsFor } from '@/lib/auth/permissions'
import { checkRateLimit } from '@/lib/rate-limit'
import { memberDisplayName, notifyPartnerTeamChange } from '@/lib/notifications/lifecycle'

export const runtime = 'nodejs'

/**
 * POST /api/partner/invites/accept — accept a partner/mentor/staff invite.
 *
 * Two invite shapes share this one table (`partner_invites`):
 *   - Org-scoped (partner_id set): partner peer-invites, mentor invites.
 *   - Staff (partner_id null): admin/reviewer/content_developer invites sent
 *     from /admin/team when no account exists yet — see
 *     app/api/admin/team/route.ts and schema-reference/05.11-staff-invites.sql.
 *
 * Two auth paths:
 *   - Authenticated: the logged-in invitee accepts, elevated to the invite's
 *     role. Identity and non-capture are proven BEFORE any elevation (strict
 *     email binding always; cross-org hijack guard for org-scoped invites only
 *     — a staff invite matches the direct-add path's own unconditional
 *     overwrite, since a super-admin-initiated staff grant is already fully
 *     authorized).
 *   - No session: only when `invited_email` has NO usable Supabase account
 *     — the account is created and signed in server-side (possession of the
 *     invite token substitutes for a password), then elevated the same way.
 *     An email whose account has been used (signed in at least once, or holds
 *     a non-candidate role / another org's role) still gets 401 — auto-login
 *     must never apply to a live account, or anyone could hijack one just by
 *     sending it an "invite".
 *
 *     Exception — a NEVER-USED account (never signed in, no role beyond
 *     candidate in no other org) is claimed instead of refused. These are
 *     left behind by an earlier accept that failed half-way, or by the
 *     invitee hitting the signup form before confirming. Nothing in them can
 *     be hijacked, but someone else could have created one with the invitee's
 *     email and a password they know, so claiming it first REPLACES the
 *     password with a random one and confirms the email.
 *
 *     If a freshly created account can't be signed in or elevated, it is
 *     deleted again, so a retry starts clean instead of hitting 'email_exists'.
 *
 * SECURITY PATH:
 *   1. rate limit (per token hash)                         → 429
 *   2. invite resolved by token hash                       → 404
 *   3. state guards: already-accepted 409 / expired 410
 *   4a. [authenticated] STRICT EMAIL BINDING                → 403
 *   4b. [authenticated, org-scoped only] cross-org hijack guard → 409
 *   4c. [no session] admin.createUser — 'email_exists' → claim if never used,
 *       else 401 { email } (the page offers sign-in or an emailed sign-in link)
 *   4d. [no session] generateLink + verifyOtp establishes a real session
 *   5. elevateUser(role, partner_id from the invite, permissions for staff)
 *      — on failure of 4d/5 an account created in 4c is deleted again
 *   6. mark accepted atomically (.eq status 'pending')
 *   7. reviewer disciplines applied from the invite (staff invites only)
 *
 * The no-session existence check is `admin.createUser`'s own unique-constraint
 * failure, not a `listUsers` scan — that's DB-authoritative and can't silently
 * miss an existing account past a page size, which here would mean skipping
 * the hijack guard against a real account.
 *
 * Elevate BEFORE mark = retryable: if elevate fails the invite stays pending.
 * Table work uses the service-role client (mirrors /api/redeem). The token,
 * hashed_token, and action_link are never logged.
 */
export async function POST(request: Request) {
  try {
    // 1. PARSE
    let json: unknown
    try {
      json = await request.json()
    } catch {
      return NextResponse.json({ error: 'invalid request body' }, { status: 400 })
    }
    const token = (json as { token?: unknown })?.token
    if (typeof token !== 'string' || token.length === 0) {
      return NextResponse.json({ error: 'token required' }, { status: 400 })
    }
    const tokenHash = hashInviteToken(token)

    // 2. RATE LIMIT — the no-session path can mint real accounts + sessions.
    const rateLimit = checkRateLimit({
      key: `invite:accept:${tokenHash}`,
      limit: 10,
      windowMs: 60 * 60_000,
    })
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'too many attempts, try again later' },
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
      )
    }

    // 3. LOOKUP (service-role) by hash
    const { data: invite, error: lookupErr } = await supabaseServer
      .from('partner_invites')
      .select('id, partner_id, invited_email, status, expires_at, invited_by, role, pending_disciplines')
      .eq('token_hash', tokenHash)
      .maybeSingle()
    if (lookupErr) {
      // A genuine query error (e.g. a column that doesn't exist yet) is NOT
      // the same as "no matching row" — conflating the two here previously
      // surfaced schema drift as a confusing "invite not found" to the user.
      console.error('[invites/accept] invite lookup failed', lookupErr.message)
      return NextResponse.json({ error: 'internal error' }, { status: 500 })
    }
    if (!invite) {
      return NextResponse.json({ error: 'invite not found' }, { status: 404 })
    }

    // 4. STATE GUARDS (order mirrors /redeem)
    if (invite.status === 'accepted') {
      return NextResponse.json({ error: 'invite already accepted' }, { status: 409 })
    }
    if (new Date(invite.expires_at) <= new Date()) {
      return NextResponse.json({ error: 'invite expired' }, { status: 410 })
    }

    // 5. SESSION BRANCH
    const supabase = await createClient()
    const { data: { user: sessionUser } } = await supabase.auth.getUser()

    let targetUserId: string
    let targetEmail: string
    let provisioned = false
    // Set only when THIS request created the account — undoes it if a later
    // step fails, so the invitee isn't left with an account they can't use.
    let rollback: (() => Promise<void>) | null = null

    if (sessionUser?.email) {
      // 5a. STRICT EMAIL BINDING — before elevate. Applies to every invite.
      if (sessionUser.email.toLowerCase().trim() !== invite.invited_email.toLowerCase().trim()) {
        return NextResponse.json(
          { error: 'this invite is not for your account' },
          { status: 403 }
        )
      }

      // 5b. CROSS-ORG HIJACK GUARD — org-scoped invites only (partner/mentor).
      //     A staff invite (partner_id null — admin/reviewer/content_developer,
      //     sent from /admin/team) has no organisation to hijack, and matches
      //     the direct-add path in app/api/admin/team/route.ts, which already
      //     unconditionally overwrites user_roles with no hijack check at all.
      if (invite.partner_id !== null) {
        const { data: existing, error: exErr } = await supabaseServer
          .from('user_roles')
          .select('role, partner_id')
          .eq('user_id', sessionUser.id)
          .maybeSingle()
        if (exErr) return NextResponse.json({ error: exErr.message }, { status: 500 })
        if (
          isCrossOrgHijack({
            existing: existing as { role: string; partner_id: string | null } | null,
            partnerId: invite.partner_id,
            allowedRoles: ['candidate'],
          })
        ) {
          return NextResponse.json(
            { error: 'This account already has a role in another organisation' },
            { status: 409 }
          )
        }
      }

      targetUserId = sessionUser.id
      targetEmail = sessionUser.email
    } else {
      // No session — create the account, or claim a never-used one.
      const { data: created, error: createErr } = await supabaseServer.auth.admin.createUser({
        email: invite.invited_email,
        email_confirm: true,
      })

      if (created?.user) {
        const createdId = created.user.id
        targetUserId = createdId
        rollback = async () => {
          await supabase.auth.signOut().catch(() => {})
          const { error } = await supabaseServer.auth.admin.deleteUser(createdId)
          if (error) console.error('[invites/accept] rollback deleteUser failed', error.message)
        }
      } else if (createErr?.code === 'email_exists') {
        const claimed = await claimNeverUsedAccount(invite.invited_email, invite.partner_id)
        if (claimed.kind === 'error') {
          return NextResponse.json({ error: 'could not sign in' }, { status: 500 })
        }
        if (claimed.kind === 'in_use') {
          // A live account — they must sign in themselves. The email is
          // returned so the page can offer an emailed sign-in link; only the
          // invite-token holder (the invitee) can get this far.
          return NextResponse.json(
            { error: 'not authenticated', email: invite.invited_email },
            { status: 401 }
          )
        }
        targetUserId = claimed.userId
      } else {
        console.error('[invites/accept] createUser failed', createErr?.message)
        return NextResponse.json({ error: 'could not create account' }, { status: 500 })
      }

      const signedIn = await signInWithMagicLink(supabase, invite.invited_email)
      if (!signedIn) {
        await rollback?.()
        return NextResponse.json({ error: 'could not sign in' }, { status: 500 })
      }

      targetEmail = invite.invited_email
      provisioned = true
    }

    // 6. ELEVATE (role from the invite, partner_id FORCED from the invite row).
    // Staff invites (partner_id null) get real permissions for their role —
    // partner/mentor keep the {} default (their access is gated by
    // requirePartner/requireMentor, not the permissions JSON).
    const { error: elevErr } = await elevateUser({
      targetUserId,
      email: targetEmail,
      role: invite.role,
      partnerId: invite.partner_id,
      grantedBy: invite.invited_by ?? targetUserId,
      permissions: invite.partner_id === null ? defaultPermissionsFor(invite.role) : undefined,
    })
    if (elevErr) {
      // Do NOT mark accepted — the invite stays pending and is retryable.
      console.error('[invites/accept] elevate failed', elevErr.message)
      await rollback?.()
      return NextResponse.json({ error: 'could not complete acceptance' }, { status: 500 })
    }

    // 7. MARK ACCEPTED (only after elevate). The .eq('status','pending') makes
    //    the mark atomic against a concurrent double-accept.
    const { error: markErr } = await supabaseServer
      .from('partner_invites')
      .update({
        status: 'accepted',
        accepted_at: new Date().toISOString(),
        accepted_by: targetUserId,
      })
      .eq('id', invite.id)
      .eq('status', 'pending')
    if (markErr) {
      // Elevation already succeeded — the mark is bookkeeping. Log, don't fail.
      console.error('[invites/accept] failed to mark accepted', markErr.message)
    }

    // 8. Reviewer disciplines carried on the invite (staff invite only —
    // mirrors app/api/admin/team/route.ts's direct-add delete+insert).
    if (invite.role === 'reviewer' && invite.pending_disciplines?.length) {
      await supabaseServer.from('reviewer_disciplines').delete().eq('reviewer_id', targetUserId)
      await supabaseServer.from('reviewer_disciplines').insert(
        invite.pending_disciplines.map((d: string) => ({ reviewer_id: targetUserId, discipline: d }))
      )
    }

    // Spec 23: partner.team_member_joined to the partner's other admins.
    // Staff invites (partner_id null) have no partner team to tell.
    if (invite.partner_id) {
      await notifyPartnerTeamChange({
        eventKey: 'partner.team_member_joined',
        partnerId: invite.partner_id,
        memberUserId: targetUserId,
        memberName: await memberDisplayName(targetUserId, targetEmail),
        role: invite.role,
        changeId: `invite:${invite.id}`,
      })
    }

    return NextResponse.json({
      success: true,
      partner_id: invite.partner_id,
      role: invite.role,
      provisioned,
    })
  } catch (err) {
    console.error('[invites/accept] unexpected error', err)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}

type CookieClient = Awaited<ReturnType<typeof createClient>>

/**
 * Sign the browser in as `email` without a password: mint a magic-link token
 * server-side and verify it on the COOKIE-BOUND client, so the session lands
 * in this response's cookies (same mechanism auth/callback uses for OTP).
 * Never logs the token or link.
 */
async function signInWithMagicLink(supabase: CookieClient, email: string): Promise<boolean> {
  const { data: link, error: linkErr } = await supabaseServer.auth.admin.generateLink({
    type: 'magiclink',
    email,
  })
  if (linkErr || !link?.properties?.hashed_token) {
    console.error('[invites/accept] generateLink failed', linkErr?.message)
    return false
  }
  const { error: verifyErr } = await supabase.auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  })
  if (verifyErr) {
    console.error('[invites/accept] verifyOtp failed', verifyErr.message)
    return false
  }
  return true
}

/**
 * Decide whether the existing account for `email` can be claimed by the
 * invite. Claimable only if it has NEVER signed in and holds no role that the
 * invite couldn't grant over anyway (none, or candidate not tied to another
 * organisation). Before handing it over, the password is replaced with a
 * random one and the email confirmed — so a password set by whoever created
 * the account (possibly not the invitee) stops working.
 */
async function claimNeverUsedAccount(
  email: string,
  partnerId: string | null
): Promise<{ kind: 'claimed'; userId: string } | { kind: 'in_use' } | { kind: 'error' }> {
  // generateLink on an existing email returns that user — a DB-authoritative
  // lookup, unlike a paged listUsers scan. The link itself is discarded.
  const { data: lookup, error: lookupErr } = await supabaseServer.auth.admin.generateLink({
    type: 'magiclink',
    email,
  })
  if (lookupErr || !lookup?.user) {
    console.error('[invites/accept] existing-account lookup failed', lookupErr?.message)
    return { kind: 'error' }
  }
  const user = lookup.user
  if (user.last_sign_in_at) return { kind: 'in_use' }

  const { data: existing, error: roleErr } = await supabaseServer
    .from('user_roles')
    .select('role, partner_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (roleErr) {
    console.error('[invites/accept] role lookup failed', roleErr.message)
    return { kind: 'error' }
  }
  const row = existing as { role: string; partner_id: string | null } | null
  const blocked = partnerId
    ? isCrossOrgHijack({ existing: row, partnerId, allowedRoles: ['candidate'] })
    : !!row && (row.role !== 'candidate' || !!row.partner_id)
  if (blocked) return { kind: 'in_use' }

  const { error: scrubErr } = await supabaseServer.auth.admin.updateUserById(user.id, {
    password: randomBytes(32).toString('base64url'),
    email_confirm: true,
  })
  if (scrubErr) {
    console.error('[invites/accept] could not reset unused account', scrubErr.message)
    return { kind: 'error' }
  }

  console.info('[invites/accept] claimed never-used account', user.id)
  return { kind: 'claimed', userId: user.id }
}
