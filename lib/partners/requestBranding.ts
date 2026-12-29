import { headers } from 'next/headers'
import type { PartnerBranding } from '@/lib/partners/branding'
import { decodeSocialLinksHeader } from '@/lib/partners/socialLinks'

/**
 * The partner branding for the current request, read from the x-partner-*
 * headers middleware.ts sets on a resolved partner subdomain. No DB call.
 * Null on the main domain (neutral Evidentize branding).
 *
 * Presentation only: never use this to grant or deny access.
 */
export async function getRequestBranding(): Promise<PartnerBranding | null> {
  const h = await headers()
  const partnerId = h.get('x-partner-id')
  if (!partnerId) return null
  return {
    id: partnerId,
    name: h.get('x-partner-name') ?? '',
    logo_url_icon: h.get('x-partner-logo-icon'),
    logo_url_on_light: h.get('x-partner-logo-light'),
    logo_url_on_dark: h.get('x-partner-logo-dark'),
    primary_color: h.get('x-partner-primary'),
    secondary_color: h.get('x-partner-secondary'),
    social_links: decodeSocialLinksHeader(h.get('x-partner-socials')),
  }
}

/** CSS custom-property overrides that re-theme every brand utility underneath. */
export function brandCssVars(branding: PartnerBranding | null): Record<string, string> {
  const vars: Record<string, string> = {}
  if (branding?.primary_color) vars['--color-navy'] = branding.primary_color
  if (branding?.secondary_color) vars['--color-teal'] = branding.secondary_color
  return vars
}
