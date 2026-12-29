'use client'

import { useState } from 'react'
import { Menu, X } from 'lucide-react'
import { NotificationBell } from '@/components/notifications/NotificationBell'

/**
 * Frame for the partner and mentor consoles. A sidebar on large screens; below
 * that, a compact bar on top with the same nav behind a menu button, so pages
 * get the full width of the phone.
 */
export function ConsoleShell({
  label,
  name,
  logoUrl,
  inboxHref,
  nav,
  children,
}: {
  label: string
  name: string
  logoUrl?: string | null
  inboxHref: string
  nav: React.ReactNode
  children: React.ReactNode
}) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 lg:flex lg:gap-8 lg:py-8">
      <aside className="mb-6 border-b border-slate-200 pb-4 lg:mb-0 lg:w-64 lg:shrink-0 lg:border-b-0 lg:pb-0">
        <div className="flex items-center gap-3 lg:mb-1 lg:flex-wrap">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- partner logos are arbitrary remote URLs
            <div className="shrink-0 lg:basis-full"><img src={logoUrl} alt="" className="h-8 w-8 rounded object-contain" /></div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal">{label}</p>
            <p className="truncate text-sm font-bold text-navy lg:hidden">{name}</p>
          </div>
          <NotificationBell inboxHref={inboxHref} align="left" />
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="console-nav"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-navy hover:bg-slate-100 lg:hidden"
          >
            {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
        <h2 className="mb-6 hidden break-words text-lg font-bold leading-snug text-navy lg:block">{name}</h2>
        <div
          id="console-nav"
          className={`${menuOpen ? 'mt-4' : 'hidden'} lg:mt-0 lg:block`}
          // Close after choosing a page; the layout stays mounted between pages.
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a')) setMenuOpen(false)
          }}
        >
          {nav}
        </div>
      </aside>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  )
}
