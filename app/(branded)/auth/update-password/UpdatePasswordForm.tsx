'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Eye, EyeOff, CheckCircle } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import { useBranding } from '@/components/branding/BrandingProvider'
import { MIN_PASSWORD_LENGTH } from '@/lib/auth/passwordRecovery'

export function UpdatePasswordForm({ email, next }: { email: string | null; next: string }) {
  const branding = useBranding()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expired, setExpired] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/auth/update-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, next }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean
        redirectTo?: string
        error?: string
        code?: string
      }

      if (!res.ok || !data.success) {
        if (data.code === 'recovery_expired') setExpired(true)
        setError(data.error ?? 'Could not update your password. Please try again.')
        setLoading(false)
        return
      }

      setDone(true)
      // Full navigation so the header and every server component pick up the
      // signed-in session cleanly.
      setTimeout(() => window.location.assign(data.redirectTo ?? '/'), 1200)
    } catch {
      setError('Network error. Please try again.')
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header variant="solid" />
      <main className="flex-1 flex items-center justify-center px-6 py-16 pt-28">
        <div className="w-full max-w-[440px]">
          <div className="bg-white rounded-2xl border border-border-light shadow-lg p-8 md:p-10">
            <div className="flex justify-center mb-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- partner logos are arbitrary remote URLs */}
              <img
                src={branding?.logo_url_on_light ?? '/evidentize-logo-colour.png'}
                alt={branding?.name ?? 'Evidentize'}
                className="h-10 w-auto"
              />
            </div>

            {done ? (
              <div className="text-center py-2" role="status">
                <div className="flex items-center justify-center mb-4">
                  <CheckCircle size={48} className="text-teal" />
                </div>
                <h2 className="text-xl font-bold text-navy mb-2">Password updated</h2>
                <p className="text-sm text-gray-500 leading-relaxed">
                  Your new password is saved. Taking you back in…
                </p>
              </div>
            ) : (
              <>
                <h1 className="text-2xl font-bold text-navy text-center mb-2">
                  Choose a new password
                </h1>
                <p className="text-sm text-center text-gray-500 mb-8">
                  {email ? (
                    <>
                      For <span className="font-medium text-navy">{email}</span>
                    </>
                  ) : (
                    'Enter a new password for your account'
                  )}
                </p>

                {error && (
                  <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3 mb-6" role="alert">
                    {error}
                    {expired && (
                      <>
                        {' '}
                        <Link href="/auth/reset-password" className="font-medium underline">
                          Request a new link
                        </Link>
                      </>
                    )}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                  <div>
                    <label
                      htmlFor="new-password"
                      className="block text-xs font-medium text-navy uppercase tracking-brand-xs mb-1.5"
                    >
                      New password
                    </label>
                    <div className="relative">
                      <input
                        id="new-password"
                        type={showPw ? 'text' : 'password'}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                        autoComplete="new-password"
                        required
                        minLength={MIN_PASSWORD_LENGTH}
                        autoFocus
                        className="sim-input w-full rounded-lg px-4 py-3 pr-10 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPw(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                        aria-label={showPw ? 'Hide password' : 'Show password'}
                      >
                        {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="confirm-password"
                      className="block text-xs font-medium text-navy uppercase tracking-brand-xs mb-1.5"
                    >
                      Confirm new password
                    </label>
                    <input
                      id="confirm-password"
                      type={showPw ? 'text' : 'password'}
                      value={confirm}
                      onChange={e => setConfirm(e.target.value)}
                      autoComplete="new-password"
                      required
                      minLength={MIN_PASSWORD_LENGTH}
                      className="sim-input w-full rounded-lg px-4 py-3 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="bg-navy text-white w-full py-3 rounded-lg text-sm font-medium uppercase tracking-brand-sm hover:opacity-90 transition-opacity disabled:opacity-60 mt-2 cursor-pointer"
                  >
                    {loading ? 'Saving…' : 'Update Password'}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  )
}
