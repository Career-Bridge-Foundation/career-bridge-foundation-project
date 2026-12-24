import { NextResponse } from 'next/server'
import { createClient, supabaseServer } from '@/lib/supabase/server'
import { notify } from '@/lib/notifications'
import { checkPartnerSeats, notifyCandidateRedeemed, notifyCodeExhausted } from '@/lib/notifications/partnerOps'
import { checkRateLimit } from '@/lib/rate-limit'
import { normalizeCodeInput } from '@/lib/entitlement/sponsorCode'

export const runtime = 'nodejs'

/**
 * POST /api/candidate/redeem-code
 *
 * Redeems a sponsor code for the authenticated candidate, granting credits
 * into their ledger. The code is normalised (whitespace + hyphens stripped,
 * lowercased) before lookup — storage has no hyphen, see the "code format
 * change" note in schema-reference/spec-18-sponsor-codes.sql.
 *
 * Body: { code: string }
 *
 * Distinct error messages (per Spec 15 — partners must be able to diagnose):
 *   invalid_code        — not found (same message as wrong-partner to prevent enumeration
 *                          of which partners exist, but wrong_partner below is distinct
 *                          per Spec 18 acceptance criterion 3)
 *   wrong_partner        — code belongs to a different partner than this candidate's
 *   code_expired        — past expires_at
 *   code_revoked        — revoked_at is set
 *   code_exhausted      — redemptions_used >= max_redemptions (distinct from invalid)
 *   already_redeemed    — this candidate already redeemed this code
 *
 * Write order (not fully atomic — see comment below):
 *   1. Atomically increment redemptions_used (WHERE guard prevents over-issuance)
 *   2. Insert credit_ledger grant
 *   3. Insert code_redemptions record
 *
 * Gap: steps 2 and 3 are not wrapped in a transaction. A failure between them
 * leaves the candidate with credits but no redemption record, or a redemption
 * record without credits. Both are recoverable via manual ledger adjustment.
 * A full RPC is not mandated by the spec for this path (only activation is
 * security-critical). This gap is logged if it occurs.
 */
export async function POST(request: Request) {
  try {
    // 1. AUTH
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // 1.5 RATE LIMIT — per candidate and per IP (Spec 18 security-critical:
    // brute-force redemption attempts must be rate limited and logged).
    const forwardedFor = request.headers.get('x-forwarded-for')
    const ip = forwardedFor ? forwardedFor.split(',')[0].trim() : 'unknown'

    const userLimit = checkRateLimit({ key: `redeem-code:user:${user.id}`, limit: 10, windowMs: 60 * 60_000 })
    const ipLimit = checkRateLimit({ key: `redeem-code:ip:${ip}`, limit: 10, windowMs: 60 * 60_000 })

    if (!userLimit.allowed || !ipLimit.allowed) {
      const retryAfterSeconds = Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds)
      console.warn('[candidate/redeem-code] rate limit exceeded', { userId: user.id, ip })
      return NextResponse.json(
        { error: 'too many attempts — try again later', code: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
      )
    }

    // 2. PARSE BODY
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'invalid request body' }, { status: 400 })
    }

    const rawCode = (body as { code?: unknown })?.code
    if (typeof rawCode !== 'string' || !rawCode.trim()) {
      return NextResponse.json({ error: 'code required' }, { status: 400 })
    }

    const code = normalizeCodeInput(rawCode)

    // 3. RESOLVE PORTFOLIO
    const { data: portfolio } = await supabaseServer
      .from('portfolio_profiles')
      .select('id, provisioned_by_partner')
      .eq('user_id', user.id)
      .maybeSingle()

    if (!portfolio) {
      return NextResponse.json({ error: 'portfolio not found' }, { status: 404 })
    }

    // 4. LOOK UP CODE
    const { data: sponsorCode } = await supabaseServer
      .from('sponsor_codes')
      .select('id, partner_id, cohort_id, credits_per_redemption, max_redemptions, redemptions_used, expires_at, revoked_at')
      .eq('code', code)
      .maybeSingle()

    if (!sponsorCode) {
      return NextResponse.json({ error: 'invalid code', code: 'invalid_code' }, { status: 404 })
    }

    // 4.5 PARTNER-MATCH CHECK — a code may only be redeemed by a candidate of
    // the minting partner (Spec 18 decision 4 / acceptance criterion 3). The
    // platform is B2B-only; every candidate arrives through a partner invite,
    // so this closes the obvious cross-partner abuse path. Message is
    // distinct from invalid_code so a partner-admin can diagnose it.
    if (sponsorCode.partner_id !== portfolio.provisioned_by_partner) {
      return NextResponse.json(
        { error: 'this code belongs to a different partner', code: 'wrong_partner' },
        { status: 403 },
      )
    }

    // 5. VALIDATE STATE (ordered: revoked → expired → exhausted)
    if (sponsorCode.revoked_at) {
      return NextResponse.json({ error: 'this code is no longer valid', code: 'code_revoked' }, { status: 410 })
    }

    if (new Date(sponsorCode.expires_at) <= new Date()) {
      return NextResponse.json({ error: 'this code has expired', code: 'code_expired' }, { status: 410 })
    }

    // 6. CHECK ALREADY REDEEMED BY THIS CANDIDATE
    const { data: existing } = await supabaseServer
      .from('code_redemptions')
      .select('id')
      .eq('code_id', sponsorCode.id)
      .eq('candidate_id', portfolio.id)
      .maybeSingle()

    if (existing) {
      return NextResponse.json(
        { error: 'this code has already been applied to your account', code: 'already_redeemed' },
        { status: 409 },
      )
    }

    // 7. ATOMICALLY INCREMENT redemptions_used (WHERE guard prevents over-issuance)
    // Flips status to 'exhausted' in the same update when this redemption is
    // the last one — status is stored/maintained by this transaction, not
    // derived at read time (see schema-reference/spec-18-sponsor-codes.sql).
    const nextRedemptionsUsed = sponsorCode.redemptions_used + 1
    const { data: incremented } = await supabaseServer
      .from('sponsor_codes')
      .update({
        redemptions_used: nextRedemptionsUsed,
        ...(nextRedemptionsUsed >= sponsorCode.max_redemptions ? { status: 'exhausted' } : {}),
      })
      .eq('id', sponsorCode.id)
      .lt('redemptions_used', sponsorCode.max_redemptions)  // guard
      .is('revoked_at', null)
      .select('id, credits_per_redemption, partner_id, cohort_id')
      .maybeSingle()

    if (!incremented) {
      // Another candidate redeemed the last slot between our SELECT and UPDATE
      return NextResponse.json(
        { error: 'this code has been fully redeemed', code: 'code_exhausted' },
        { status: 409 },
      )
    }

    const creditsGranted = incremented.credits_per_redemption as number
    const partnerId      = incremented.partner_id as string
    const cohortId       = incremented.cohort_id as string | null

    // 8. GRANT CREDITS (credit_ledger)
    const { error: ledgerError } = await supabaseServer
      .from('credit_ledger')
      .insert({
        candidate_id:   portfolio.id,
        partner_id:     partnerId,
        cohort_id:      cohortId,
        delta:          creditsGranted,
        reason:         'code_redemption',
        source_code_id: sponsorCode.id,
      })

    if (ledgerError) {
      console.error('[candidate/redeem-code] ledger insert failed — redemptions_used already incremented', ledgerError)
      return NextResponse.json({ error: 'could not grant credits' }, { status: 500 })
    }

    // 9. RECORD REDEMPTION
    const { error: redemptionError } = await supabaseServer
      .from('code_redemptions')
      .insert({
        code_id:         sponsorCode.id,
        candidate_id:    portfolio.id,
        credits_granted: creditsGranted,
      })

    if (redemptionError) {
      // Credits ARE in the ledger. Redemption record is bookkeeping — log and continue.
      console.error('[candidate/redeem-code] redemption record failed (credits granted)', redemptionError)
    }

    await notify({
      eventKey: 'payments.credits_added',
      recipients: [{ userId: user.id }],
      partnerId,
      subject: { type: 'sponsor_code', id: sponsorCode.id as string },
      payload: { credits: creditsGranted, source: 'sponsor_code' },
      // One code can be redeemed once per candidate (code_redemptions).
      dedupeKey: `payments.credits_added:code:${sponsorCode.id}:${portfolio.id}`,
    })

    // Spec 23 7.3: tell the partner (in-app collapsed hourly, email in the
    // daily summary), and flag the code if this was its last redemption.
    await notifyCandidateRedeemed({
      partnerId,
      candidateUserId: user.id,
      fallbackName: (user.user_metadata?.full_name as string | undefined) ?? null,
      via: 'code',
      refId: `${sponsorCode.id}:${portfolio.id}`,
    })
    if (nextRedemptionsUsed >= sponsorCode.max_redemptions) {
      await notifyCodeExhausted({ partnerId, codeId: sponsorCode.id as string })
    }
    await checkPartnerSeats(partnerId)

    return NextResponse.json({ ok: true, credits_granted: creditsGranted })
  } catch (err) {
    console.error('[candidate/redeem-code] unexpected error', err)
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
