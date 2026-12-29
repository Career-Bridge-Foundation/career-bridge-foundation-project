'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AlertTriangle, Info, Megaphone, Wrench, X } from 'lucide-react'
import { formatWindow, isSafeLink, linkify } from '@/lib/notifications/announcementFormat'

// Spec 23 section 11.3: announcement banners at the top of each console,
// for the active window. Dismissal is per user; critical ones can't be
// dismissed. Maintenance windows show in the viewer's own timezone (11.5).
// System banners (11.6, e.g. partner access ended) arrive in the same list
// with system: true and are dismissed through their own route.

type Item = {
  id: string
  title: string
  body: string
  severity: 'info' | 'warning' | 'critical'
  kind: 'general' | 'maintenance' | 'legal'
  ctaLabel: string | null
  ctaUrl: string | null
  windowStartsAt: string | null
  windowEndsAt: string | null
  dismissible: boolean
  system?: boolean
}

const STYLE: Record<Item['severity'], string> = {
  info: 'border-sky-200 bg-sky-50 text-navy',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  critical: 'border-red-300 bg-red-50 text-red-900',
}

const REFRESH_MS = 10 * 60_000

export function AnnouncementBanner() {
  const pathname = usePathname()
  const [items, setItems] = useState<Item[]>([])
  const [hidden, setHidden] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/announcements/active', { cache: 'no-store' })
      if (!res.ok) return
      const body = (await res.json()) as { items?: Item[] }
      setItems(body.items ?? [])
    } catch {
      // A banner problem never breaks the page.
    }
  }, [])

  useEffect(() => {
    let last = 0
    const run = () => {
      if (Date.now() - last < 60_000) return
      last = Date.now()
      void load()
    }
    run()
    const timer = window.setInterval(run, REFRESH_MS)
    const onFocus = () => document.visibilityState === 'visible' && run()
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [load])

  async function dismiss(id: string) {
    setHidden((h) => new Set(h).add(id))
    const item = items.find((i) => i.id === id)
    const res = await (item?.system
      ? fetch('/api/announcements/system-dismiss', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) })
      : fetch(`/api/announcements/${id}/dismiss`, { method: 'POST' })
    ).catch(() => null)
    if (!res?.ok) setHidden((h) => {
      const next = new Set(h)
      next.delete(id)
      return next
    })
  }

  const visible = items.filter(
    // No point asking for the terms on the page that shows them.
    (i) => !hidden.has(i.id) && !(i.id === 'sys:terms_required' && pathname.startsWith('/accept-terms')),
  )
  if (!visible.length) return null

  return (
    <div>
      {visible.map((a) => {
        const Icon = a.kind === 'maintenance' ? Wrench : a.severity === 'critical' ? AlertTriangle : a.severity === 'warning' ? Megaphone : Info
        const cta = a.ctaLabel && a.ctaUrl && isSafeLink(a.ctaUrl) ? a.ctaUrl : null
        return (
          <div key={a.id} role={a.severity === 'critical' ? 'alert' : 'status'} className={`border-b ${STYLE[a.severity]}`}>
            <div className="mx-auto flex max-w-6xl items-start gap-3 px-6 py-3 text-sm">
              <Icon size={18} aria-hidden="true" className="mt-0.5 flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{a.title}</p>
                {a.windowStartsAt && (
                  <p className="mt-0.5 font-medium">Planned maintenance: {formatWindow(a.windowStartsAt, a.windowEndsAt)}</p>
                )}
                <p className="mt-0.5 whitespace-pre-line">
                  {linkify(a.body).map((seg, i) =>
                    seg.href ? (
                      <a key={i} href={seg.href} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">
                        {seg.text}
                      </a>
                    ) : (
                      <span key={i}>{seg.text}</span>
                    ),
                  )}
                </p>
                {cta && (
                  cta.startsWith('/') ? (
                    <Link href={cta} className="mt-1 inline-block font-semibold underline underline-offset-2">{a.ctaLabel}</Link>
                  ) : (
                    <a href={cta} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block font-semibold underline underline-offset-2">{a.ctaLabel}</a>
                  )
                )}
              </div>
              {a.dismissible && (
                <button
                  type="button"
                  onClick={() => dismiss(a.id)}
                  aria-label={`Dismiss announcement: ${a.title}`}
                  className="flex-shrink-0 rounded p-1 hover:bg-black/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
