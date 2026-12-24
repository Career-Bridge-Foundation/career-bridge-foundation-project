'use client'

import { useState, Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Eye, EyeOff } from 'lucide-react'
import { AuthHeader, AuthFooter } from '@/components/auth/AuthChrome'
import { useBranding } from '@/components/branding/BrandingProvider'
import { createClient } from '@/lib/supabase/client'
import { sanitizeNextPath } from '@/lib/auth/sanitizeNextPath'

function LoginForm() {
  const branding = useBranding()
  // Branding is only present on a partner subdomain (acme.evidentize.io).
  const partnerMode = !!branding
  const suspendedMessage = partnerMode
    ? `Your access has been suspended. Contact ${branding.name} if you think this is a mistake.`
    : 'Your access has been suspended. Contact the Evidentize team if you think this is a mistake.'
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlError = searchParams.get('error')
  const nextParam = searchParams.get('next')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const supabase = createClient()

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      // Supabase reports a banned (admin-suspended) account as "User is banned".
      setError(/banned/i.test(error.message) ? suspendedMessage : error.message)
      setLoading(false)
      return
    }
    // Honor a validated invite ?next= (e.g. /accept-invite?token=…) before the
    // role-based redirect. Push the sanitizeNextPath() RETURN value, never raw
    // nextParam — login redirects client-side without callback's origin-prefixing,
    // so this validator is the only open-redirect guard on this path.
    const safeNext = sanitizeNextPath(nextParam)
    // Partner subdomain: hand off to "/" with a full navigation so middleware
    // decides on the server where this user goes (partner → Console, talent →
    // Dashboard, someone this partner never invited → /not-invited).
    if (partnerMode) { window.location.assign(safeNext); return }
    if (safeNext !== '/') { router.push(safeNext); return }
    // Redirect based on role
    if (data.user) {
      const { data: roleRow } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', data.user.id)
        .maybeSingle()
      const role = roleRow?.role ?? 'candidate'
      if (role === 'reviewer') { router.push('/reviewer'); return }
      if (role === 'partner') { router.push('/partner'); return }
      if (role === 'mentor') { router.push('/mentor'); return }
      if (role === 'admin' || role === 'super_admin' || role === 'content_developer') {
        router.push('/admin')
        return
      }
    }
    router.push('/')
  }

  async function handleOAuth(provider: 'google' | 'linkedin_oidc') {
    setLoading(true)
    setError(null)
    const callbackUrl = nextParam
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextParam)}`
      : `${window.location.origin}/auth/callback`
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl },
    })
    if (error) {
      setError(error.message)
      setLoading(false)
    }
  }

  const displayError =
    error || (urlError === 'account_suspended' ? suspendedMessage : urlError)

  return (
    <div className="min-h-screen flex flex-col">
      <AuthHeader />
      <main className="flex-1 flex items-center justify-center px-6 py-16 pt-28">
        <div className="w-full max-w-[440px]">
          <div className="bg-white rounded-2xl border border-border-light shadow-lg p-8 md:p-10">
            <div className="flex justify-center mb-4">
              <img
                src={branding?.logo_url_on_light ?? "/evidentize-logo-colour.png"}
                alt={branding?.name ?? "Evidentize"}
                className="h-10 w-auto"
              />
            </div>

            <p className="text-sm text-center text-gray-500 mb-8">
              {partnerMode ? `Sign in to ${branding.name}` : 'Sign in to continue your simulations'}
            </p>

            {displayError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3 mb-6">
                {displayError}
              </div>
            )}

            <form onSubmit={handleEmailLogin} className="flex flex-col gap-4">
              <div>
                <label className="block text-xs font-medium text-navy uppercase tracking-brand-xs mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="sim-input w-full rounded-lg px-4 py-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-navy uppercase tracking-brand-xs mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    className="sim-input w-full rounded-lg px-4 py-3 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="text-right -mt-1">
                <Link
                  href={nextParam ? `/auth/reset-password?next=${encodeURIComponent(nextParam)}` : '/auth/reset-password'}
                  className="text-xs text-link-blue hover:opacity-80"
                >
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="bg-navy text-white w-full py-3 rounded-lg text-sm font-medium uppercase tracking-brand-sm hover:opacity-90 transition-opacity disabled:opacity-60 mt-2"
              >
                {loading ? 'Signing in…' : 'Sign In'}
              </button>
            </form>

            <div className="flex items-center gap-4 my-6">
              <div className="flex-1 h-px bg-border-light" />
              <span className="text-xs text-gray-400 uppercase tracking-brand-sm">or</span>
              <div className="flex-1 h-px bg-border-light" />
            </div>

            <div className="flex flex-col gap-3">
              <button
                onClick={() => handleOAuth('google')}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 border border-border-light bg-white rounded-lg py-3 text-sm font-medium hover:bg-grey-bg transition-colors disabled:opacity-60"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                Continue with Google
              </button>

              <button
                onClick={() => handleOAuth('linkedin_oidc')}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 border border-border-light bg-white rounded-lg py-3 text-sm font-medium hover:bg-grey-bg transition-colors disabled:opacity-60"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="#0A66C2">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
                </svg>
                Continue with LinkedIn
              </button>
            </div>

            {/* Partner talents are provisioned by the partner: no open sign-up. */}
            {partnerMode ? (
              <p className="text-center text-xs text-gray-400 mt-8">
                Accounts are created by {branding.name}. Use the invite link you were sent to get started.
              </p>
            ) : (
              <p className="text-center text-sm text-gray-500 mt-8">
                Don&apos;t have an account?{' '}
                <Link href="/auth/signup" className="text-link-blue hover:opacity-80 font-medium">
                  Sign up
                </Link>
              </p>
            )}
          </div>
        </div>
      </main>
      <AuthFooter />
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}
