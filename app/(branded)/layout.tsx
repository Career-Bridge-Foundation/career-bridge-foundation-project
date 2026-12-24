import type { CSSProperties } from 'react'
import { BrandingProvider } from '@/components/branding/BrandingProvider'
import { brandCssVars, getRequestBranding } from '@/lib/partners/requestBranding'

// Reading request headers opts this segment into dynamic rendering; declare it
// explicitly to match the codebase pattern for header-dependent segments
// (e.g. app/admin/layout.tsx, app/partner/page.tsx).
export const dynamic = 'force-dynamic'

// Partner-aware <title>/OG/Twitter metadata lives in app/layout.tsx
// (generateMetadata + title template) so it covers every route, not just this
// group, and isn't lost when a page sets its own title.

/**
 * (branded) route-group layout — Spec 05.4 Phase 2a.
 *
 * Reads the x-partner-* headers (resolved by the Phase 1 middleware; no DB call
 * here, see lib/partners/requestBranding.ts) and:
 *  - provides the partner branding to client components via <BrandingProvider>
 *  - overrides the brand CSS custom properties (--color-navy / --color-teal) on
 *    a root <div> so every Tailwind brand utility underneath re-themes with zero
 *    per-component edits. Vars are set ONLY when present, so a neutral request
 *    (apex / unknown subdomain) keeps the global @theme defaults.
 *
 * Presentation only — branding never gates access.
 */
export default async function BrandedLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const branding = await getRequestBranding()

  return (
    <BrandingProvider value={branding}>
      <div style={brandCssVars(branding) as CSSProperties}>{children}</div>
    </BrandingProvider>
  )
}
