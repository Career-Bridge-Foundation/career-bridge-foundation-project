/**
 * POST /api/redeem — partner token redemption (downstream half of Partners).
 *
 * A logged-in candidate POSTs { token } (the JWT minted by
 * POST /api/partners/tokens, delivered via …/redeem?token=<jwt>). We verify the
 * token, bind it to the logged-in account by email, provision discipline
 * entitlements, and mark the token redeemed.
 *
 * Auth uses the cookie/SSR client (the logged-in user); all table work uses the
 * service-role client. Mirrors app/api/account/profile/route.ts.
 *
 * Fail-closed ordering: entitlements are provisioned BEFORE the token is marked
 * redeemed, so a failure leaves the token retryable rather than burned. The
 * token / JWT is never logged.
 */

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { supabaseServer } from '@/lib/supabase/server'
import {
  verifyPartnerToken,
  hashPartnerToken,
  PartnerTokenVerificationError,
} from '@/lib/partners/token'
import { ensurePortfolioProfile } from '@/lib/portfolio/ensureProfile'
import { recordAcceptanceForActiveVersions } from '@/lib/terms/recordAcceptanceForActiveVersions'
import { getPartnerDisciplineRange, isInRange } from '@/lib/partners/disciplineRange'
import { notify } from '@/lib/notifications'
import { checkPartnerSeats, notifyCandidateRedeemed } from '@/lib/notifications/partnerOps'

export const runtime = 'nodejs'

// Spec 23: account.welcome, once per person ever (the dedupe key makes a
// second redemption or activation a no-op). notify() never throws and
// sends after the response, so awaiting it only covers its database writes.
async function sendWelcome(userId: string, partnerId: string | null, firstName: string | null) {
  await notify({
    eventKey: 'account.welcome',
    recipients: [{ userId }],
    partnerId,
    subject: { type: 'user', id: userId },
    payload: { firstName },
    dedupeKey: `account.welcome:${userId}`,
  })
}

export async function POST(request: Request) {
  try {
    // 1. AUTH (cookie client)
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user || !user.email) {
      return NextResponse.json({ error: 'not authenticated' }, { status: 401 })
    }

    // 2. PARSE BODY
    let json: unknown
    try {
      json = await request.json()
    } catch {
      return NextResponse.json(
        { error: 'invalid request body' },
        { status: 400 }
      )
    }

    const token = (json as { token?: unknown })?.token
    if (typeof token !== 'string' || token.length === 0) {
      return NextResponse.json({ error: 'token required' }, { status: 400 })
    }

    // 3. VERIFY TOKEN
    try {
      await verifyPartnerToken(token)
    } catch (e) {
      if (e instanceof PartnerTokenVerificationError) {
        if (e.code === 'EXPIRED') {
          return NextResponse.json({ error: 'token expired' }, { status: 410 })
        }
        // INVALID_SIGNATURE | INVALID_AUDIENCE | INVALID_ISSUER | MALFORMED
        return NextResponse.json({ error: 'invalid token' }, { status: 400 })
      }
      throw e // unexpected → outer catch → 500
    }

    // 4. LOOKUP ROW (service-role)
    const { data: row } = await supabaseServer
      .from('partner_tokens')
      .select('*')
      .eq('token_hash', hashPartnerToken(token))
      .maybeSingle()

    if (!row) {
      return NextResponse.json({ error: 'token not found' }, { status: 404 })
    }

    // 5. GUARDS (distinct, in order)
    if (row.revoked_at !== null) {
      return NextResponse.json({ error: 'token revoked' }, { status: 403 })
    }
    if (row.redeemed_at !== null) {
      return NextResponse.json(
        { error: 'token already redeemed' },
        { status: 409 }
      )
    }
    if (new Date(row.expires_at) <= new Date()) {
      return NextResponse.json({ error: 'token expired' }, { status: 410 })
    }

    // 6. STRICT EMAIL BINDING
    // Normalize both sides (lowercase+trim) defensively so the binding doesn't
    // depend on candidate_email having been normalized at insert time.
    if (user.email.toLowerCase().trim() !== row.candidate_email.toLowerCase().trim()) {
      return NextResponse.json(
        { error: 'this token is not for your account' },
        { status: 403 }
      )
    }

    // 7. RESOLVE PORTFOLIO
    const displayName =
      row.candidate_name ??
      (user.user_metadata?.full_name as string | undefined) ??
      user.email.split('@')[0]

    await ensurePortfolioProfile(user.id, displayName, supabaseServer)

    const { data: portfolio } = await supabaseServer
      .from('portfolio_profiles')
      .select('id, country, provisioned_by_partner')
      .eq('user_id', user.id)
      .maybeSingle()

    const portfolioId: string | undefined = portfolio?.id
    if (!portfolioId) {
      // ensure just ran — shouldn't happen, but fail closed.
      return NextResponse.json(
        { error: 'could not resolve portfolio' },
        { status: 500 }
      )
    }

    // Carry the country captured at invite onto the portfolio. Only if not
    // already set — a candidate redeeming a second token must not have their
    // country silently overwritten (country-and-pricing amendment). Older
    // tokens minted before this field existed have row.country === null, so
    // the outer check already leaves the profile untouched in that case.
    if (!portfolio?.country && row.country) {
      const { error: countryError } = await supabaseServer
        .from('portfolio_profiles')
        .update({ country: row.country })
        .eq('id', portfolioId)
        .is('country', null)

      if (countryError) {
        console.error('[redeem] failed to set country from token (non-fatal)', countryError)
      }
    }

    // Stamp the legacy single-partner link column. candidate_entitlements.
    // granted_by_partner (set below) is the real source of truth for
    // multi-partner invites, but portfolio_profiles.provisioned_by_partner
    // is still what /api/candidate/{checkout-link,packs,activate} gate
    // purchases on — leaving it null strands every candidate invited
    // through this route with "not provisioned by a partner". Only set if
    // unset, same guard as country above, so a second token from a
    // different partner doesn't silently reassign it.
    if (!portfolio?.provisioned_by_partner) {
      const { error: provisionedByError } = await supabaseServer
        .from('portfolio_profiles')
        .update({ provisioned_by_partner: row.partner_id })
        .eq('id', portfolioId)
        .is('provisioned_by_partner', null)

      if (provisionedByError) {
        console.error('[redeem] failed to set provisioned_by_partner from token (non-fatal)', provisionedByError)
      }
    }

    // 8. PROVISION ENTITLEMENTS (idempotent via the unique constraint)
    // Spec 20: only grant disciplines still inside the partner's range — an
    // admin may have narrowed it between mint and redemption.
    const range = await getPartnerDisciplineRange(row.partner_id as string)
    const inRange = (row.disciplines as string[]).filter((d) => isInRange(range, d))

    // An invite restores access removed BEFORE it was created, never after:
    // an older unused invite must not undo a later, deliberate removal.
    const { data: revokedRows, error: revokedError } = await supabaseServer
      .from('candidate_entitlements')
      .select('discipline, revoked_at')
      .eq('candidate_id', portfolioId)
      .in('discipline', inRange)
      .not('revoked_at', 'is', null)

    if (revokedError) {
      console.error('[redeem] failed to check removed entitlements', revokedError)
      // Do NOT mark redeemed — candidate can retry.
      return NextResponse.json(
        { error: 'could not provision entitlements' },
        { status: 500 }
      )
    }

    const invitedAt = new Date(row.created_at as string)
    const removedSinceInvite = new Set(
      (revokedRows ?? [])
        .filter((r) => new Date(r.revoked_at as string) >= invitedAt)
        .map((r) => r.discipline as string)
    )
    const grantable = inRange.filter((d) => !removedSinceInvite.has(d))
    if (grantable.length === 0) {
      return NextResponse.json(
        { error: 'this invite is no longer valid — ask your programme to send a new one' },
        { status: 403 }
      )
    }

    // The upsert only touches columns it is given, so the revoke columns must be
    // cleared explicitly or a re-invited candidate's old row stays revoked.
    const grantedAt = new Date().toISOString()
    const rows = grantable.map((discipline: string) => ({
      candidate_id: portfolioId,
      discipline,
      granted_by_partner: row.partner_id,
      requires_programme_terms: row.requires_programme_terms ?? true,
      granted_at: grantedAt,
      revoked_at: null,
      revoked_by: null,
      revoked_reason: null,
    }))

    const { error: entError } = await supabaseServer
      .from('candidate_entitlements')
      .upsert(rows, { onConflict: 'candidate_id,discipline' })

    if (entError) {
      console.error('[redeem] failed to provision entitlements', entError)
      // Do NOT mark redeemed — candidate can retry.
      return NextResponse.json(
        { error: 'could not provision entitlements' },
        { status: 500 }
      )
    }

    // 9. MARK REDEEMED (only after entitlements succeeded).
    // The .is('redeemed_at', null) guard makes the mark itself atomic against a
    // concurrent double-redeem race.
    const { error: redeemError } = await supabaseServer
      .from('partner_tokens')
      .update({ redeemed_at: new Date().toISOString(), redeemed_by: portfolioId })
      .eq('id', row.id)
      .is('redeemed_at', null)

    if (redeemError) {
      // Entitlements ARE provisioned — the grant succeeded. The mark is
      // bookkeeping, so don't fail the request; just log it server-side.
      console.error('[redeem] failed to mark token redeemed', redeemError)
    }

    // 10. RECORD ACCEPTANCE inline — folds what used to be a separate
    // /accept-terms visit into this same flow for a brand-new candidate who
    // already previewed and confirmed these documents before signing up
    // (see GET /api/redeem/preview). Best-effort: if this doesn't succeed,
    // /accept-terms's middleware gate is still the authoritative backstop
    // on the candidate's very next request — nothing is silently bypassed.
    await recordAcceptanceForActiveVersions({
      sessionClient: supabase,
      partnerId: row.partner_id as string,
      requiresProgrammeTerms: (row.requires_programme_terms as boolean | null) ?? true,
      ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: request.headers.get('user-agent'),
    })

    await sendWelcome(user.id, row.partner_id as string, displayName.split(/\s+/)[0] || null)

    // Spec 23 7.3: tell the partner, and check seats (a redeemed link grants
    // entitlements, which is what a seat counts).
    await notifyCandidateRedeemed({
      partnerId: row.partner_id as string,
      candidateUserId: user.id,
      fallbackName: displayName,
      via: 'invite',
      refId: row.id as string,
    })
    await checkPartnerSeats(row.partner_id as string)

    // 11. SUCCESS
    return NextResponse.json({
      ok: true,
      disciplines: grantable,
      portfolio_id: portfolioId,
    })
  } catch (err) {
    console.error('[redeem] unexpected error', err)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
