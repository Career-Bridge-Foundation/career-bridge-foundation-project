import { resolvePartnerSender } from '@/lib/email/sender'
import { partnerAppUrl } from '@/lib/partners/branding'
import { supabaseServer } from '@/lib/supabase/server'

// Everything an email or in-app template needs to know about whose name it
// goes out under. resolvePartnerSender() stays the only sender resolver
// (Spec 23 decision 5); this only adds the app URL links should point at.

export type Brand = {
  /** Display name: the partner's brand name, or "Evidentize". */
  name: string
  from: string
  replyTo: string | null
  logoUrl: string | null
  accentColor: string
  senderDomain: string
  /** Base URL for links: the partner subdomain when assigned (section 9.1.4). */
  appUrl: string
  /** Partner-neutral app URL, for portfolio and unsubscribe links. */
  neutralAppUrl: string
  isNeutral: boolean
}

const DEFAULT_ACCENT = '#003359'

export function neutralAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? 'https://app.evidentize.io').replace(/\/+$/, '')
}

export async function resolveBrand(partnerId: string | null): Promise<Brand> {
  const neutralUrl = neutralAppUrl()
  const sender = await resolvePartnerSender(partnerId)

  let appUrl = neutralUrl
  if (partnerId) {
    const { data } = await supabaseServer.from('partners').select('subdomain').eq('id', partnerId).maybeSingle()
    appUrl = partnerAppUrl((data?.subdomain as string | null) ?? null, neutralUrl)
  }

  return {
    name: sender.partnerName,
    from: sender.from,
    replyTo: sender.replyTo,
    logoUrl: sender.logoUrl,
    accentColor: sender.accentColor || DEFAULT_ACCENT,
    senderDomain: sender.domain,
    appUrl,
    neutralAppUrl: neutralUrl,
    isNeutral: !partnerId,
  }
}

/** Turns an app-relative path ("/account/notifications") into an absolute URL. */
export function absoluteUrl(base: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  return `${base.replace(/\/+$/, '')}/${pathOrUrl.replace(/^\/+/, '')}`
}
