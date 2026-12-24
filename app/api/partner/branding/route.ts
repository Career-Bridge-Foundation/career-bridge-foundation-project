import { NextResponse } from 'next/server'
import { requirePartner } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { isValidHexColor } from '@/lib/validation/hexColor'
import { SOCIAL_PLATFORMS, normaliseSocialUrl, type PartnerSocialLinks } from '@/lib/partners/socialLinks'

export const runtime = 'nodejs'

/**
 * PATCH /api/partner/branding — a partner updates their OWN brand colours.
 *
 * SCOPING (structural): partnerId comes ONLY from requirePartner()'s ctx. The
 * body is destructured to {primary_color, secondary_color} — no partner_id/id is
 * ever read from the body — and the row is selected solely by ctx.partnerId. A
 * body carrying a foreign partner_id/id is inert. Service-role write (partners
 * RLS is staff-only; partners have no RLS write path), so code is the boundary.
 *
 * primary_color: required-shape when present, valid hex, NOT clearable.
 * secondary_color: valid hex OR null (clearable).
 * social_links: object of { platform: https URL }; replaces the stored set.
 *   Empty string / null for a platform removes it. Unknown platforms and
 *   non-https URLs are rejected, so nothing unsafe reaches the footer.
 */
export async function PATCH(request: Request) {
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid JSON' }, { status: 400 })
  }

  // Destructure ONLY the colour fields — nothing else from the body is referenced.
  const { primary_color, secondary_color, social_links } = (body ?? {}) as {
    primary_color?: unknown
    secondary_color?: unknown
    social_links?: unknown
  }

  if (primary_color !== undefined && (typeof primary_color !== 'string' || !isValidHexColor(primary_color))) {
    return NextResponse.json({ error: 'primary_color must be a valid hex colour (#RGB or #RRGGBB)' }, { status: 400 })
  }
  if (
    secondary_color !== undefined &&
    secondary_color !== null &&
    (typeof secondary_color !== 'string' || !isValidHexColor(secondary_color))
  ) {
    return NextResponse.json({ error: 'secondary_color must be a valid hex colour or null' }, { status: 400 })
  }

  let socialLinks: PartnerSocialLinks | undefined
  if (social_links !== undefined) {
    if (!social_links || typeof social_links !== 'object' || Array.isArray(social_links)) {
      return NextResponse.json({ error: 'social_links must be an object' }, { status: 400 })
    }
    socialLinks = {}
    const known = new Map(SOCIAL_PLATFORMS.map((p) => [p.key as string, p]))
    for (const [key, raw] of Object.entries(social_links as Record<string, unknown>)) {
      const platform = known.get(key)
      if (!platform) {
        return NextResponse.json({ error: `unknown social platform: ${key}` }, { status: 400 })
      }
      if (raw === null || (typeof raw === 'string' && raw.trim() === '')) continue // cleared
      const url = normaliseSocialUrl(raw)
      if (!url) {
        return NextResponse.json(
          { error: `${platform.label} must be a full https:// link` },
          { status: 400 },
        )
      }
      socialLinks[platform.key] = url
    }
  }

  const updates: Record<string, string | null | PartnerSocialLinks> = {}
  if (primary_color !== undefined) updates.primary_color = primary_color as string
  if (secondary_color !== undefined) updates.secondary_color = (secondary_color as string | null) ?? null
  if (socialLinks !== undefined) updates.social_links = socialLinks
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'no branding fields to update' }, { status: 400 })
  }
  updates.updated_at = new Date().toISOString()

  // Scoped write: the authenticated partner id is the only selector.
  const { data, error } = await supabaseServer
    .from('partners')
    .update(updates)
    .eq('id', ctx.partnerId)
    .select(socialLinks !== undefined ? 'primary_color, secondary_color, social_links' : 'primary_color, secondary_color')
    .maybeSingle()

  if (error) {
    console.error('[partner/branding] update failed', error.message)
    return NextResponse.json({ error: 'could not save branding' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, ...((data ?? {}) as Record<string, unknown>) }, { status: 200 })
}
