import type { CSSProperties } from 'react'
import { redirect } from 'next/navigation'
import type { PartnerBranding } from '@/lib/partners/branding'
import { BrandingProvider } from '@/components/branding/BrandingProvider'
import { requirePartner } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { ConsoleNav } from './_console-nav'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { EmailBouncingBanner } from '@/components/notifications/EmailBouncingBanner'
import { AnnouncementBanner } from '@/components/notifications/AnnouncementBanner'
import { PushPrompt } from '@/components/notifications/PushPrompt'

export const dynamic = 'force-dynamic'

export default async function PartnerConsoleLayout({ children }: { children: React.ReactNode }) {
  // Gate the whole console (each section also guards, but fail fast here).
  let ctx
  try {
    ctx = await requirePartner()
  } catch {
    redirect('/auth/login?next=/partner')
  }

  // Branding by authenticated partnerId — reliable regardless of which host
  // the partner admin logs in through (main app domain or their own
  // subdomain). Previously this read the x-partner-* headers, which only
  // resolve on the partner's own subdomain host, so a partner logging in via
  // the shared app domain saw neutral colours even after saving their own.
  const { data: partner } = await supabaseServer
    .from('partners')
    .select('name, primary_color, secondary_color, logo_url_icon, logo_url_on_light, logo_url_on_dark')
    .eq('id', ctx.partnerId)
    .maybeSingle()

  const branding: PartnerBranding | null = partner
    ? {
        id: ctx.partnerId!,
        name: partner.name ?? '',
        logo_url_icon: partner.logo_url_icon,
        logo_url_on_light: partner.logo_url_on_light,
        logo_url_on_dark: partner.logo_url_on_dark,
        primary_color: partner.primary_color,
        secondary_color: partner.secondary_color,
      }
    : null
  const brandVars: Record<string, string> = {}
  if (branding?.primary_color) brandVars['--color-navy'] = branding.primary_color
  if (branding?.secondary_color) brandVars['--color-teal'] = branding.secondary_color

  return (
    <BrandingProvider value={branding}>
      <div style={brandVars as CSSProperties} className="min-h-screen bg-slate-50">
        <div className="mx-auto flex max-w-6xl gap-8 px-6 py-8">
          <aside className="w-64 shrink-0">
            {branding?.logo_url_icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={branding.logo_url_icon}
                alt={branding.name}
                className="mb-4 h-8 w-8 rounded object-contain"
              />
            )}
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-teal">Partner Console</p>
              <NotificationBell inboxHref="/partner/notifications" align="left" />
            </div>
            <h2 className="mb-6 text-lg font-bold leading-snug text-navy break-words">{partner?.name ?? 'Partner'}</h2>
            <ConsoleNav />
          </aside>
          <main className="min-w-0 flex-1">
            <div className="mb-4 overflow-hidden rounded-lg empty:hidden">
              <EmailBouncingBanner />
              <AnnouncementBanner />
              <PushPrompt allowPrompt />
            </div>
            {children}
          </main>
        </div>
      </div>
    </BrandingProvider>
  )
}
