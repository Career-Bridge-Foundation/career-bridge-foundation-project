import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { subdomainFromHost, resolvePartnerBranding } from '@/lib/partners/branding'
import { encodeSocialLinksHeader } from '@/lib/partners/socialLinks'

const PARTNER_HEADERS = [
  'x-partner-id',
  'x-partner-name',
  'x-partner-logo-icon',
  'x-partner-logo-light',
  'x-partner-logo-dark',
  'x-partner-primary',
  'x-partner-secondary',
  'x-partner-socials',
  'x-partner-subdomain',
] as const

// ── Partner subdomain app (acme.evidentize.io) ─────────────────────────────
// A partner subdomain is not a marketing site: it is a sign-in page plus the
// signed-in user's own area. These paths work without a session there; every
// other page sends a signed-out visitor to the branded sign-in page.
const PARTNER_HOST_PUBLIC_PREFIXES = [
  '/auth', '/accept-invite', '/redeem', '/legal', '/unsubscribe', '/not-invited',
]
// Marketing pages live on the marketing site, never on a partner subdomain.
const PARTNER_HOST_BLOCKED_PREFIXES = ['/how-it-works', '/purchase']
// Where each role lands on a partner subdomain.
const PARTNER_HOST_HOME: Record<string, string> = {
  partner: '/partner',
  mentor: '/mentor',
  candidate: '/dashboard',
  reviewer: '/reviewer',
  admin: '/admin',
  super_admin: '/admin',
  content_developer: '/admin/simulations',
}
// Evidentize staff may use any partner subdomain (support, QA); they are
// never partner members, so they skip the membership check.
const STAFF_ON_PARTNER_HOST = new Set(['admin', 'super_admin', 'content_developer', 'reviewer'])

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

export async function middleware(request: NextRequest) {
  // Spec 23 Slice 5: the push service worker is a static script. Browsers
  // refuse a service worker that redirects, and the dashboard isolation
  // below would redirect staff roles, so it skips everything here.
  if (request.nextUrl.pathname === '/sw.js') return NextResponse.next()

  // ── Spec 05.4 Phase 1: host→partner branding (presentation-only) ──────────
  // Strip any client-supplied x-partner-* first (anti-spoof), then set fresh
  // values only when we positively resolve a partner from the subdomain.
  // This block must never redirect, throw, or affect access — branding ≠ auth.
  for (const h of PARTNER_HEADERS) request.headers.delete(h)

  const { pathname: _p } = request.nextUrl
  const skipBranding =
    _p.startsWith('/api') ||
    _p.startsWith('/admin') ||
    _p.startsWith('/reviewer') ||
    _p.startsWith('/_next')

  if (!skipBranding) {
    const subdomain = subdomainFromHost(request.headers.get('host'))

    // Portfolios are the candidate's own permanent, verified artefact —
    // never tied to a partner's subdomain, which can disappear if that
    // partner leaves. Redirect unconditionally on ANY detected subdomain,
    // even one that no longer resolves to an active partner below (an
    // orphaned subdomain must still redirect, not 404 or serve a stale
    // page) — this is the guarantee itself, not just a link-generation
    // convention; it holds regardless of how the request arrived (an old
    // bookmark, a shared link, a search result). subdomainFromHost() already
    // returns null for "app" itself (RESERVED_SUBDOMAINS), so this can't loop.
    //
    // Deliberately '/portfolio/' (trailing slash), NOT the bare '/portfolio'
    // index — that page has nothing to protect yet: for a candidate who
    // already has a portfolio it just internally redirects to /portfolio/
    // [slug] (which DOES hit this check on that follow-up request), and for
    // one who doesn't, it's an empty "you don't have one yet" state with a
    // plain relative "Go to Simulations" link. Forcing that page onto the
    // canonical host protected nothing and only stranded candidates with no
    // portfolio yet on app.evidentize.io with no way back to their own
    // subdomain.
    //
    // /portfolio/edit is the talent's own editor, not a public portfolio. It
    // stays on the subdomain, where they're signed in (sessions are per host).
    if (subdomain && _p.startsWith('/portfolio/') && _p !== '/portfolio/edit') {
      // Local dev (acme.localhost:3000) goes to app.localhost, the local
      // stand-in for the live app host, and with a temporary redirect so
      // browsers don't cache it. Not plain localhost: Next sees that as its
      // own origin, makes the redirect relative, and it loops.
      const [localName, localPort] = (request.headers.get('host') ?? '').split(':')
      const isLocal = localName.toLowerCase().endsWith('.localhost')
      const canonicalBase = isLocal
        ? `http://app.localhost${localPort ? `:${localPort}` : ''}`
        : process.env.NEXT_PUBLIC_BASE_URL ?? 'https://app.evidentize.io'
      const canonicalUrl = new URL(_p + request.nextUrl.search, canonicalBase)
      // Carry the subdomain the visitor came from, so the portfolio page's
      // "Back to Home" (and Header nav) can send them back to it instead of
      // stranding them on the canonical host. An explicit ?from= wins.
      if (!canonicalUrl.searchParams.has('from')) {
        canonicalUrl.searchParams.set('from', subdomain)
      }
      return NextResponse.redirect(canonicalUrl, isLocal ? 307 : 308)
    }

    if (subdomain) {
      const partner = await resolvePartnerBranding(subdomain) // null-safe, never throws
      if (partner) {
        request.headers.set('x-partner-id', partner.id)
        request.headers.set('x-partner-name', partner.name)
        if (partner.logo_url_icon)     request.headers.set('x-partner-logo-icon', partner.logo_url_icon)
        if (partner.logo_url_on_light) request.headers.set('x-partner-logo-light', partner.logo_url_on_light)
        if (partner.logo_url_on_dark)  request.headers.set('x-partner-logo-dark', partner.logo_url_on_dark)
        if (partner.primary_color)     request.headers.set('x-partner-primary', partner.primary_color)
        if (partner.secondary_color)   request.headers.set('x-partner-secondary', partner.secondary_color)
        const socials = encodeSocialLinksHeader(partner.social_links ?? {})
        if (socials)                   request.headers.set('x-partner-socials', socials)
        request.headers.set('x-partner-subdomain', subdomain)
      }
    }
    // apex / unknown subdomain / lookup failure → no headers set → neutral.
  }
  // ──────────────────────────────────────────────────────────────────────────

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Do not add code between createServerClient and getUser()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl

  // ── Suspended accounts ───────────────────────────────────────────────────
  // An admin "revoke access" bans the auth user. Supabase then rejects even
  // an unexpired access token with "User is banned" (user comes back null) —
  // clear the stale session cookies and tell them why, rather than leaving
  // them looking signed-in-but-broken.
  if (!user && authError && /banned/i.test(authError.message)) {
    await supabase.auth.signOut({ scope: 'local' })
    if (pathname.startsWith('/api/')) {
      const res = new NextResponse(JSON.stringify({ error: 'account_suspended' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
      supabaseResponse.cookies.getAll().forEach(c => res.cookies.set(c))
      return res
    }
    if (!pathname.startsWith('/auth')) {
      const url = request.nextUrl.clone()
      url.pathname = '/auth/login'
      url.search = '?error=account_suspended'
      const res = NextResponse.redirect(url)
      supabaseResponse.cookies.getAll().forEach(c => res.cookies.set(c))
      return res
    }
    return supabaseResponse
  }

  const isAdminPath   = pathname.startsWith('/admin') || pathname.startsWith('/api/admin')
  const isReviewerPath = pathname.startsWith('/reviewer') || pathname.startsWith('/api/reviewer')
  const isPartnerPath  = pathname.startsWith('/partner') || pathname.startsWith('/api/partner')

  // Redirect legacy admin/login to the unified auth login
  if (pathname === '/admin/login') {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/login'
    return NextResponse.redirect(url)
  }

  // ── Resolve role once (used by multiple guards below) ────────────────────
  let resolvedRole: string | null = null

  async function getRole(): Promise<string> {
    if (resolvedRole !== null) return resolvedRole
    const appMeta = (user?.app_metadata ?? {}) as { user_role?: string }
    if (appMeta.user_role) { resolvedRole = appMeta.user_role; return resolvedRole }
    if (!user) { resolvedRole = 'anonymous'; return resolvedRole }
    const { data } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle()
    resolvedRole = data?.role ?? 'candidate'
    return resolvedRole as string
  }

  // ── Partner subdomain: auth-first app, membership enforced ───────────────
  // x-partner-id is only ever set by this middleware (client values are
  // stripped above), and only for page requests on a resolved, approved
  // partner subdomain. API routes skip branding, so this block never touches
  // them: their own role checks and RLS still apply.
  // The main domain never reaches this block and behaves exactly as before.
  const partnerHostId = request.headers.get('x-partner-id')
  if (partnerHostId) {
    const redirectTo = (path: string, search = '') => {
      const url = request.nextUrl.clone()
      url.pathname = path
      url.search = search
      return NextResponse.redirect(url)
    }

    if (matchesPrefix(pathname, PARTNER_HOST_BLOCKED_PREFIXES)) return redirectTo('/')

    // Talents are provisioned by the partner, so there is no open sign-up
    // here: only the redeem / invite flows may send someone to it.
    if (pathname === '/auth/signup') {
      const next = request.nextUrl.searchParams.get('next') ?? ''
      if (!next.startsWith('/redeem') && !next.startsWith('/accept-invite')) {
        return redirectTo('/auth/login')
      }
    }

    const isPublicHere = matchesPrefix(pathname, PARTNER_HOST_PUBLIC_PREFIXES)

    if (!user) {
      // Logged out, expired session, or a protected link: back to the
      // branded sign-in page on this same subdomain.
      if (pathname === '/') return redirectTo('/auth/login')
      if (!isPublicHere) {
        return redirectTo('/auth/login', `?next=${encodeURIComponent(pathname + request.nextUrl.search)}`)
      }
    } else {
      const role = await getRole()

      // Someone this partner never invited is sent to /not-invited, which
      // signs them out and lists the partner subdomains they can use. Redeem
      // and invite pages stay open: they are how a membership is created.
      if (!isPublicHere && !STAFF_ON_PARTNER_HOST.has(role)) {
        const { data: access, error: accessError } = await supabase.rpc('my_partner_access')
        if (accessError) console.error('[middleware] my_partner_access failed', accessError.message)
        const isMember =
          !accessError &&
          Array.isArray(access) &&
          access.some((row: { partner_id?: string }) => row.partner_id === partnerHostId)
        if (!isMember) return redirectTo('/not-invited')
      }

      if (pathname === '/') return redirectTo(PARTNER_HOST_HOME[role] ?? '/dashboard')
    }
  }

  // ── Home page guard ──────────────────────────────────────────────────────
  // Authenticated dashboard users landing on / are redirected to their own
  // dashboard. Candidates and unauthenticated visitors are allowed through.
  if (pathname === '/') {
    if (user) {
      const role = await getRole()
      const dashboardRedirects: Record<string, string> = {
        reviewer:          '/reviewer',
        partner:           '/partner',
        mentor:            '/mentor',
        admin:             '/admin',
        super_admin:       '/admin',
        content_developer: '/admin/simulations',
      }
      const dest = dashboardRedirects[role]
      if (dest) {
        const url = request.nextUrl.clone()
        url.pathname = dest
        return NextResponse.redirect(url)
      }
    }
    return supabaseResponse
  }

  // ── Dashboard-only role isolation ────────────────────────────────────────
  // reviewer/partner/mentor/content_developer may only access their own
  // dashboard area, plus a small set of paths every role needs regardless
  // (sign-in/out, account settings, accepting a future invite). admin and
  // super_admin are exempt — they keep full site access (see below).
  // content_developer is scoped to /admin/simulations specifically, not all
  // of /admin — that's the only area their own sidebar nav ever shows them
  // (app/admin/_sidebar.tsx: Team/Partners/Settings are admin/super_admin-only).
  const isAuthPath = pathname.startsWith('/auth') || pathname.startsWith('/api/auth')
  const isAccountPath = pathname.startsWith('/account') || pathname.startsWith('/api/account')
  const isAcceptInvitePath =
    pathname.startsWith('/accept-invite') || pathname.startsWith('/api/partner/invites/accept')
  const isAcceptTermsPath =
    pathname.startsWith('/accept-terms') ||
    pathname.startsWith('/api/candidate/accept') ||
    pathname.startsWith('/api/candidate/acceptance-status')
  // Public legal pages (e.g. /legal/terms) must be readable by every role and
  // by a candidate who has not yet accepted — they are the text being accepted.
  const isLegalPath = pathname.startsWith('/legal')
  // Spec 23 notifications: every role's bell and inbox call /api/notifications
  // (each console's inbox page lives inside that console), and an unsubscribe
  // link must work for whoever clicks it. Both are only ever the caller's own
  // data (RLS / signed token), so they are exempt from dashboard isolation and
  // from the terms gate (the inbox carries the "accept new terms" notice).
  const isNotificationsApiPath = pathname.startsWith('/api/notifications')
  // Banners (Spec 23 section 11) load in every console, so every role needs
  // this API. Only the list is exempt from the terms gate below: for a
  // candidate with terms outstanding it returns the "accept the terms" banner
  // and nothing else (app/api/announcements/active/route.ts).
  const isAnnouncementsApiPath = pathname.startsWith('/api/announcements/')
  const isActiveBannersPath = pathname === '/api/announcements/active'
  const isUnsubscribePath = pathname.startsWith('/unsubscribe') || pathname.startsWith('/api/unsubscribe')
  // The "not invited by this partner" page signs the user out; it must render
  // for every role and before terms acceptance, or it would redirect-loop
  // with the partner-subdomain membership check above.
  const isNotInvitedPath = pathname === '/not-invited'
  const isSharedPath =
    isAuthPath || isAccountPath || isAcceptInvitePath || isAcceptTermsPath || isLegalPath ||
    isNotificationsApiPath || isAnnouncementsApiPath || isUnsubscribePath || isNotInvitedPath
  // Deliberately narrower than isSharedPath: /account is NOT exempt from the
  // candidate acceptance gate below. Spec 19 requires "no catalogue, practice
  // OR PROFILE data from any route" until both documents are accepted — the
  // broader isSharedPath (built for the dashboard-isolation guard above,
  // where /account legitimately needs to stay reachable for every role) would
  // have let a gated candidate keep reading/editing /account/profile.
  const isAcceptanceGateExempt =
    isAuthPath || isAcceptInvitePath || isAcceptTermsPath || isLegalPath ||
    isNotificationsApiPath || isActiveBannersPath || isUnsubscribePath || isNotInvitedPath

  const DASHBOARD_ONLY_PATHS: Record<string, string> = {
    reviewer: '/reviewer',
    partner: '/partner',
    mentor: '/mentor',
    content_developer: '/admin/simulations',
  }

  if (user && !isSharedPath) {
    const role = await getRole()
    const ownDashboard = DASHBOARD_ONLY_PATHS[role]
    // A content developer's inbox lives at /admin/notifications (outside
    // /admin/simulations). Only the inbox page itself: the delivery log and
    // suppressions under it are admin-only (requireAdmin on page and API).
    const isOwnStaffInbox = role === 'content_developer' && pathname === '/admin/notifications'
    if (ownDashboard && !isOwnStaffInbox && !pathname.startsWith(ownDashboard) && !pathname.startsWith(`/api${ownDashboard}`)) {
      const url = request.nextUrl.clone()
      url.pathname = ownDashboard
      url.search = ''
      return NextResponse.redirect(url)
    }
  }

  // ── Candidate acceptance gate (Spec 19) ──────────────────────────────────
  // An authenticated candidate with any outstanding document (platform terms,
  // or any partner's programme terms for a partner that has entitled them)
  // gets no catalogue, practice or profile data from any route until they
  // accept — enforced here, at the single choke point every request passes
  // through, not left to individual pages. candidate_has_outstanding_terms()
  // does the real check in one round trip; see that function's definition in
  // supabase/migrations/20260824_001_candidate_acceptance.sql.
  if (user && !isAcceptanceGateExempt) {
    const role = await getRole()
    if (role === 'candidate') {
      const { data: outstanding } = await supabase.rpc('candidate_has_outstanding_terms')
      if (outstanding) {
        if (pathname.startsWith('/api/')) {
          return new NextResponse(JSON.stringify({ error: 'terms_not_accepted' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        const url = request.nextUrl.clone()
        url.pathname = '/accept-terms'
        url.search = ''
        return NextResponse.redirect(url)
      }
    }
  }

  // ── Admin / staff routes ─────────────────────────────────────────────────
  // Defense in depth: every /admin and /api/admin path requires a staff role
  // (admin/super_admin/content_developer), enforced here at the edge so a
  // page or route handler that forgets its own requireXxx() check is still
  // blocked, rather than relying solely on per-page/per-route discipline.
  // content_developer's further restriction to /admin/simulations only is
  // already handled by DASHBOARD_ONLY_PATHS above — admin/super_admin get
  // full access within this block (full site access, by design).
  const STAFF_ROLES = ['admin', 'super_admin', 'content_developer']
  if (isAdminPath) {
    if (!user) {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const url = request.nextUrl.clone()
      url.pathname = '/auth/login'
      url.searchParams.set('next', pathname)
      return NextResponse.redirect(url)
    }

    const userRole = await getRole()

    if (!STAFF_ROLES.includes(userRole)) {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const url = request.nextUrl.clone()
      url.pathname = '/'
      return NextResponse.redirect(url)
    }
  }

  // ── Reviewer routes ──────────────────────────────────────────────────────
  if (isReviewerPath) {
    if (!user) {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const url = request.nextUrl.clone()
      url.pathname = '/auth/login'
      url.searchParams.set('next', '/reviewer')
      return NextResponse.redirect(url)
    }

    const userRole = await getRole()

    if (userRole !== 'reviewer') {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const url = request.nextUrl.clone()
      url.pathname = '/'
      return NextResponse.redirect(url)
    }
  }

  // ── Partner routes ───────────────────────────────────────────────────────
  // Spec 18 acceptance criterion 7: /partner/* must be gated in middleware,
  // not only by the page-level requirePartner() check.
  // The invite-accept endpoint is exempt: the invitee isn't a partner until
  // it succeeds, and the route enforces its own token + email-binding checks.
  if (isPartnerPath && !isAcceptInvitePath) {
    if (!user) {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const url = request.nextUrl.clone()
      url.pathname = '/auth/login'
      url.searchParams.set('next', '/partner')
      return NextResponse.redirect(url)
    }

    const userRole = await getRole()

    if (userRole !== 'partner') {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const url = request.nextUrl.clone()
      url.pathname = '/'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot)).*)',
  ],
}