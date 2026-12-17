'use client'
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import { CheckCircle, AlertCircle } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import { useBranding } from '@/components/branding/BrandingProvider'
import { createClient } from '@/lib/supabase/client'

type State =
  | { kind: 'loading' }
  | { kind: 'no_token' }
  | { kind: 'ready_to_accept'; token: string }
  | { kind: 'needs_auth'; token: string; email: string | null }
  | { kind: 'link_sent'; email: string }
  | { kind: 'accepting' }
  | { kind: 'already' }
  | { kind: 'expired' }
  | { kind: 'wrong_account' }
  | { kind: 'cross_org' }
  | { kind: 'invalid' }
  | { kind: 'error' }

function AcceptInviteInner() {
  const params = useSearchParams()
  const router = useRouter()
  const token = params.get('token')
  const branding = useBranding()
  const [state, setState] = useState<State>({ kind: 'loading' })

  async function acceptInvite(tokenToAccept: string) {
    setState({ kind: 'accepting' })
    try {
      const res = await fetch('/api/partner/invites/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenToAccept }),
      })
      const data = await res.json().catch(() => ({}))

      if (res.ok) {
        // Email-bound + cross-org checks (or, for a brand-new account, the
        // invite token itself) already proved authorization server-side, so
        // acceptance is the authorization — go straight to the console.
        const role = typeof data?.role === 'string' ? data.role : 'partner'
        const dest =
          role === 'mentor' ? '/mentor' :
          role === 'reviewer' ? '/reviewer' :
          role === 'partner' ? '/partner' :
          '/admin' // admin, content_developer, super_admin
        router.replace(data?.provisioned ? `${dest}?welcome=1` : dest)
        return
      }

      if (res.status === 401) {
        // This email already has an account that has been used — it can't be
        // signed in automatically. The server returns the invited email so we
        // can offer an emailed sign-in link instead of a password.
        const email = typeof data?.email === 'string' ? data.email : null
        setState({ kind: 'needs_auth', token: tokenToAccept, email })
      } else if (res.status === 409) {
        // Two distinct 409s: already-accepted vs cross-org hijack.
        if (typeof data?.error === 'string' && data.error.includes('already accepted')) {
          setState({ kind: 'already' })
        } else {
          setState({ kind: 'cross_org' })
        }
      } else if (res.status === 410) {
        setState({ kind: 'expired' })
      } else if (res.status === 403) {
        setState({ kind: 'wrong_account' })
      } else if (res.status === 400 || res.status === 404) {
        setState({ kind: 'invalid' })
      } else {
        setState({ kind: 'error' })
      }
    } catch {
      setState({ kind: 'error' })
    }
  }

  useEffect(() => {
    let cancelled = false

    async function run() {
      if (!token) {
        setState({ kind: 'no_token' })
        return
      }

      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (cancelled) return

      if (user) {
        // Already signed in — accept immediately, same as before.
        await acceptInvite(token)
        return
      }

      // No session: require one explicit click before accepting. A scanner
      // or link-preview bot that executes JS but never clicks a button can no
      // longer silently burn the invite the way an auto-fire would allow.
      setState({ kind: 'ready_to_accept', token })
    }

    run()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  // Token-preserving auth links. The accept URL (with token) is the return
  // destination, URL-encoded so its own ?token= survives as part of `next`.
  // No signup link: this screen only shows when the email already has an
  // account, and invitees are never meant to create one with a password.
  const returnTo = token ? `/accept-invite?token=${encodeURIComponent(token)}` : '/accept-invite'
  const loginHref = `/auth/login?next=${encodeURIComponent(returnTo)}`
  const [sendingLink, setSendingLink] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)

  async function sendSignInLink(email: string) {
    setSendingLink(true)
    setLinkError(null)
    const supabase = createClient()
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        // Back through /auth/callback to this page — signed in, the invite
        // is then accepted automatically.
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(returnTo)}`,
      },
    })
    setSendingLink(false)
    if (error) {
      setLinkError('We couldn’t send the link just now. Please try again in a minute, or sign in with your password.')
      return
    }
    setState({ kind: 'link_sent', email })
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header variant="solid" />
      <main className="flex-1 flex items-center justify-center px-6 py-16 pt-28">
        <div className="w-full max-w-[460px]">
          <div className="bg-white rounded-2xl border border-border-light shadow-lg p-8 md:p-10 text-center">
            <div className="flex justify-center mb-4">
              <img
                src={branding?.logo_url_on_light ?? '/evidentize-logo-colour.png'}
                alt={branding?.name ?? 'Evidentize'}
                className="h-10 w-auto"
              />
            </div>

            {state.kind === 'loading' && (
              <p className="text-sm text-gray-500 py-6">Checking your invitation…</p>
            )}

            {state.kind === 'accepting' && (
              <p className="text-sm text-gray-500 py-6">Setting up your access…</p>
            )}

            {state.kind === 'ready_to_accept' && (
              <>
                <h1 className="text-2xl font-bold text-navy mb-2">You&rsquo;ve been invited</h1>
                <p className="text-sm text-gray-500 leading-relaxed mb-8">
                  Accept your invitation to set up your account and get straight to your dashboard.
                </p>
                <button
                  onClick={() => acceptInvite(state.token)}
                  className="block w-full rounded-lg bg-navy text-white text-sm font-semibold py-3 hover:opacity-90"
                >
                  Accept invitation
                </button>
              </>
            )}

            {state.kind === 'needs_auth' && (
              <>
                <h1 className="text-2xl font-bold text-navy mb-2">You&rsquo;ve been invited</h1>
                <p className="text-sm text-gray-500 leading-relaxed mb-8">
                  {state.email ? <><strong className="text-navy">{state.email}</strong> already</> : 'This email already'}{' '}
                  has an account. Sign in to accept your invitation, or we can email you a
                  sign-in link.
                </p>
                {linkError && (
                  <p className="mb-4 text-sm text-red-600">{linkError}</p>
                )}
                {state.email && (
                  <button
                    onClick={() => sendSignInLink(state.email!)}
                    disabled={sendingLink}
                    className="block w-full rounded-lg bg-navy text-white text-sm font-semibold py-3 mb-3 hover:opacity-90 disabled:opacity-60"
                  >
                    {sendingLink ? 'Sending…' : 'Email me a sign-in link'}
                  </button>
                )}
                <Link
                  href={loginHref}
                  className={
                    state.email
                      ? 'block w-full rounded-lg border border-border-light text-navy text-sm font-semibold py-3 hover:bg-gray-50'
                      : 'block w-full rounded-lg bg-navy text-white text-sm font-semibold py-3 hover:opacity-90'
                  }
                >
                  Sign in with password
                </Link>
              </>
            )}

            {state.kind === 'link_sent' && (
              <>
                <div className="flex items-center justify-center mb-4">
                  <CheckCircle size={48} className="text-teal" />
                </div>
                <h1 className="text-2xl font-bold text-navy mb-2">Check your email</h1>
                <p className="text-sm text-gray-500 leading-relaxed">
                  We&rsquo;ve sent a sign-in link to <strong className="text-navy">{state.email}</strong>.
                  Open it on this device and your invitation will be accepted automatically.
                </p>
              </>
            )}

            {state.kind === 'already' && (
              <>
                <div className="flex items-center justify-center mb-4">
                  <CheckCircle size={48} className="text-teal" />
                </div>
                <h1 className="text-2xl font-bold text-navy mb-2">Already accepted</h1>
                <p className="text-sm text-gray-500 leading-relaxed mb-6">
                  This invitation has already been accepted — you already have access.
                </p>
                <Link
                  href="/partner"
                  className="block w-full rounded-lg bg-navy text-white text-sm font-semibold py-3 hover:opacity-90"
                >
                  Go to your console
                </Link>
              </>
            )}

            {state.kind === 'wrong_account' && (
              <>
                <div className="flex items-center justify-center mb-4">
                  <AlertCircle size={48} className="text-amber-500" />
                </div>
                <h1 className="text-2xl font-bold text-navy mb-2">Wrong account</h1>
                <p className="text-sm text-gray-500 leading-relaxed">
                  This invitation was sent to a different email address. Please sign in
                  with the email the invitation was sent to, then open the link again.
                </p>
              </>
            )}

            {state.kind === 'cross_org' && (
              <>
                <div className="flex items-center justify-center mb-4">
                  <AlertCircle size={48} className="text-amber-500" />
                </div>
                <h1 className="text-2xl font-bold text-navy mb-2">Account already in use</h1>
                <p className="text-sm text-gray-500 leading-relaxed">
                  This account already belongs to another organisation, so it can&rsquo;t
                  accept this invitation. Contact the organisation that invited you to sort
                  out access.
                </p>
              </>
            )}

            {state.kind === 'expired' && (
              <>
                <div className="flex items-center justify-center mb-4">
                  <AlertCircle size={48} className="text-amber-500" />
                </div>
                <h1 className="text-2xl font-bold text-navy mb-2">Invitation expired</h1>
                <p className="text-sm text-gray-500 leading-relaxed">
                  This invitation link has expired. Please contact the organisation that
                  invited you for a new one.
                </p>
              </>
            )}

            {(state.kind === 'invalid' || state.kind === 'no_token') && (
              <>
                <div className="flex items-center justify-center mb-4">
                  <AlertCircle size={48} className="text-amber-500" />
                </div>
                <h1 className="text-2xl font-bold text-navy mb-2">Invalid link</h1>
                <p className="text-sm text-gray-500 leading-relaxed">
                  This invitation link is invalid or incomplete. Please check the link or
                  contact the organisation that invited you.
                </p>
              </>
            )}

            {state.kind === 'error' && (
              <>
                <div className="flex items-center justify-center mb-4">
                  <AlertCircle size={48} className="text-amber-500" />
                </div>
                <h1 className="text-2xl font-bold text-navy mb-2">Something went wrong</h1>
                <p className="text-sm text-gray-500 leading-relaxed">
                  We couldn&rsquo;t process your invitation just now. Please try again in a
                  moment.
                </p>
              </>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  )
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInviteInner />
    </Suspense>
  )
}
