'use client'

import Link from 'next/link'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import { useBranding } from '@/components/branding/BrandingProvider'

/**
 * Header / footer around the auth pages (login, password reset, signup,
 * accept-invite, not-invited).
 *
 * Main domain: the normal site Header and Footer, unchanged.
 * Partner subdomain: a minimal branded bar with only the partner's logo, and
 * a one-line footer. No marketing nav, no Evidentize footer.
 */
export function AuthHeader() {
  const branding = useBranding()
  if (!branding) return <Header variant="solid" />

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-white border-b border-border-light">
      <div className="max-w-[75rem] mx-auto px-6 py-4 flex items-center">
        <Link href="/" aria-label={branding.name}>
          {branding.logo_url_on_light ? (
            // eslint-disable-next-line @next/next/no-img-element -- partner logos are arbitrary remote URLs
            <img src={branding.logo_url_on_light} alt={branding.name} className="h-10 w-auto" />
          ) : (
            <span className="text-lg font-bold text-navy">{branding.name}</span>
          )}
        </Link>
      </div>
    </header>
  )
}

export function AuthFooter() {
  const branding = useBranding()
  if (!branding) return <Footer />

  return (
    <footer className="border-t border-border-light bg-white">
      <div className="max-w-[75rem] mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-400">
        <p>
          &copy; {new Date().getFullYear()} {branding.name}
        </p>
        <p className="flex items-center gap-4">
          <Link href="/legal/terms" className="hover:text-gray-600">Terms</Link>
          <a href="https://evidentize.io/privacy-policy" className="hover:text-gray-600">Privacy</a>
          <span>
            Powered by{' '}
            <a href="https://evidentize.io" target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">
              Evidentize
            </a>
          </span>
        </p>
      </div>
    </footer>
  )
}
