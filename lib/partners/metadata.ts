import { headers } from 'next/headers'

/**
 * Partner-aware brand identity for page metadata (titles, Open Graph,
 * manifest, share image).
 *
 * Reads the x-partner-* request headers that middleware.ts sets after
 * resolving the subdomain (and strips from client requests, so they can't be
 * spoofed). No header → neutral platform brand. Middleware does not resolve a
 * partner on /admin, /reviewer or /api (platform-staff surfaces), and forces
 * /portfolio onto the canonical host, so those stay platform-branded by design.
 */

export const PLATFORM_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? 'Evidentize'
export const TAGLINE = 'Practice into proof. Proof into portfolio.'
export const DESCRIPTION =
  'Realistic workplace simulations, AI-evaluated, with a portfolio that proves what you can do.'

const CANONICAL_BASE =
  process.env.NEXT_PUBLIC_BASE_URL ??
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://app.evidentize.io')

export type BrandIdentity = {
  /** Partner name on a resolved partner subdomain, otherwise the platform name. */
  name: string
  isPartner: boolean
  primaryColor: string | null
  /**
   * Absolute base for metadata URLs. On a partner subdomain this is that
   * subdomain, so og:image points at the partner-branded image rather than
   * the canonical host's platform one.
   */
  baseUrl: URL
}

export async function getBrandIdentity(): Promise<BrandIdentity> {
  const h = await headers()
  const partnerName = h.get('x-partner-name')?.trim() || null

  let baseUrl = new URL(CANONICAL_BASE)
  if (partnerName) {
    const host = h.get('x-forwarded-host') ?? h.get('host')
    if (host) {
      const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
      try {
        baseUrl = new URL(`${proto}://${host}`)
      } catch {
        // keep the canonical base
      }
    }
  }

  return {
    name: partnerName ?? PLATFORM_NAME,
    isPartner: !!partnerName,
    primaryColor: partnerName ? h.get('x-partner-primary') : null,
    baseUrl,
  }
}
