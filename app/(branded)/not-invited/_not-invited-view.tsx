'use client'

import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { AuthHeader, AuthFooter } from '@/components/auth/AuthChrome'
import { createClient } from '@/lib/supabase/client'
import { forgetPushOnSignOut } from '@/lib/notifications/pushClient'

export type AccessiblePartner = {
  id: string
  name: string
  logoUrl: string | null
  /** The partner subdomain's sign-in page. */
  url: string
}

export function NotInvitedView({
  partnerName,
  email,
  partners,
  mainAppUrl,
}: {
  partnerName: string
  email: string | null
  partners: AccessiblePartner[]
  mainAppUrl: string
}) {
  const [signedOut, setSignedOut] = useState(false)

  // Sign out of THIS subdomain as soon as the page shows. The list above was
  // already resolved on the server, so nothing here needs the session.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await forgetPushOnSignOut()
      } catch {
        // best effort: never block sign-out on push cleanup
      }
      await createClient().auth.signOut()
      if (!cancelled) setSignedOut(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="min-h-screen flex flex-col">
      <AuthHeader />
      <main className="flex-1 flex items-center justify-center px-6 py-16 pt-28">
        <div className="w-full max-w-[480px]">
          <div className="bg-white rounded-2xl border border-border-light shadow-lg p-8 md:p-10">
            <div className="flex justify-center mb-4">
              <ShieldAlert size={44} className="text-amber-500" />
            </div>
            <h1 className="text-xl font-bold text-navy text-center mb-2">
              No access to {partnerName}
            </h1>
            <p className="text-sm text-gray-500 text-center leading-relaxed">
              {email ? <><span className="font-medium text-gray-700">{email}</span> hasn&apos;t</> : 'Your account hasn\u2019t'}{' '}
              been invited by {partnerName}, so you can&apos;t sign in here.
              {signedOut ? ' You have been signed out.' : ' Signing you out\u2026'}
            </p>

            {partners.length > 0 ? (
              <>
                <p className="mt-8 mb-3 text-xs font-medium uppercase tracking-brand-xs text-navy">
                  You have access to
                </p>
                <ul className="flex flex-col gap-2">
                  {partners.map((p) => (
                    <li key={p.id}>
                      <a
                        href={p.url}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border-light px-4 py-3 hover:bg-grey-bg transition-colors"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          {p.logoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- partner logos are arbitrary remote URLs
                            <img src={p.logoUrl} alt="" className="h-7 w-auto max-w-[96px] object-contain" />
                          ) : null}
                          <span className="text-sm font-medium text-navy truncate">{p.name}</span>
                        </span>
                        <span aria-hidden="true" className="text-teal shrink-0">→</span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-gray-400">
                  Each one opens that organisation&apos;s own sign-in page.
                </p>
              </>
            ) : (
              <div className="mt-8 text-center">
                <p className="text-sm text-gray-500 mb-4">
                  Your account isn&apos;t linked to any partner programme.
                </p>
                <a
                  href={mainAppUrl}
                  className="inline-block rounded-lg bg-navy text-white text-sm font-semibold px-6 py-3 hover:opacity-90"
                >
                  Go to Evidentize
                </a>
              </div>
            )}
          </div>
        </div>
      </main>
      <AuthFooter />
    </div>
  )
}
