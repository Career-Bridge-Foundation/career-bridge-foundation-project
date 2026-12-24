import type { CSSProperties } from 'react'
import { BrandingProvider } from '@/components/branding/BrandingProvider'
import { brandCssVars, getRequestBranding } from '@/lib/partners/requestBranding'

export const dynamic = 'force-dynamic'

/**
 * Gives the talent's own /portfolio and /portfolio/edit pages the partner's
 * branding on a partner subdomain, same as the (branded) group.
 *
 * Public /portfolio/[slug] pages are always served from the main app host
 * (middleware redirects them), where no x-partner-* headers exist, so this
 * stays neutral for them.
 */
export default async function PortfolioLayout({ children }: { children: React.ReactNode }) {
  const branding = await getRequestBranding()
  return (
    <BrandingProvider value={branding}>
      <div style={brandCssVars(branding) as CSSProperties}>{children}</div>
    </BrandingProvider>
  )
}
