import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isPartnerSubdomainLabel, partnerOrigin } from '@/lib/partners/branding'
import { NotInvitedView, type AccessiblePartner } from './_not-invited-view'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'No access' }

type AccessRow = {
  partner_id: string
  name: string | null
  subdomain: string | null
  logo_url_on_light: string | null
}

/**
 * Shown on a partner subdomain to a signed-in user that partner never invited
 * (middleware.ts sends them here). Lists the partners they DO belong to, each
 * linking to that partner's own subdomain, then signs them out of this one.
 *
 * Supabase session cookies are host-only, so signing out here does not touch
 * their sessions on other subdomains.
 */
export default async function NotInvitedPage() {
  const h = await headers()
  const partnerId = h.get('x-partner-id')
  // Only meaningful on a partner subdomain.
  if (!partnerId) redirect('/')

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')

  const { data, error } = await supabase.rpc('my_partner_access')
  if (error) console.error('[not-invited] my_partner_access failed', error.message)
  const rows = (error ? [] : (data ?? [])) as AccessRow[]

  // A member who lands here by mistake (stale tab, old link) goes home instead.
  if (rows.some((r) => r.partner_id === partnerId)) redirect('/')

  const host = h.get('host')
  const partners: AccessiblePartner[] = rows
    .filter((r) => r.subdomain && isPartnerSubdomainLabel(r.subdomain))
    .map((r) => ({
      id: r.partner_id,
      name: r.name ?? r.subdomain!,
      logoUrl: r.logo_url_on_light,
      url: `${partnerOrigin(r.subdomain!, host)}/auth/login`,
    }))

  return (
    <NotInvitedView
      partnerName={h.get('x-partner-name') ?? 'this organisation'}
      email={user.email ?? null}
      partners={partners}
      mainAppUrl={process.env.NEXT_PUBLIC_BASE_URL ?? 'https://app.evidentize.io'}
    />
  )
}
