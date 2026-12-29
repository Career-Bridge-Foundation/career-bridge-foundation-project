/**
 * Partner social links: the platforms a partner can add on /partner/branding,
 * shown as icons in the footer of their branded subdomain.
 *
 * Edge-safe (no Node APIs): used by middleware, server components, the
 * branding API and client components alike.
 */

export const SOCIAL_PLATFORMS = [
  { key: 'website', label: 'Website' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'x', label: 'X (Twitter)' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'youtube', label: 'YouTube' },
] as const

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]['key']
export type PartnerSocialLinks = Partial<Record<SocialPlatform, string>>

const KEYS = new Set<string>(SOCIAL_PLATFORMS.map((p) => p.key))
const MAX_URL_LENGTH = 300

/** An absolute https URL, or null. Anything else (javascript:, http:, junk) is rejected. */
export function normaliseSocialUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

/** Keep only known platforms with a valid https URL. Never throws. */
export function sanitizeSocialLinks(value: unknown): PartnerSocialLinks {
  const out: PartnerSocialLinks = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!KEYS.has(key)) continue
    const url = normaliseSocialUrl(raw)
    if (url) out[key as SocialPlatform] = url
  }
  return out
}

/** Header-safe encoding for the x-partner-socials request header. */
export function encodeSocialLinksHeader(links: PartnerSocialLinks): string | null {
  return Object.keys(links).length ? encodeURIComponent(JSON.stringify(links)) : null
}

export function decodeSocialLinksHeader(value: string | null): PartnerSocialLinks {
  if (!value) return {}
  try {
    return sanitizeSocialLinks(JSON.parse(decodeURIComponent(value)))
  } catch {
    return {}
  }
}
