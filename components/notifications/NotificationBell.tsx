'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bell } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useNotificationStatus, useNotificationStore } from './useNotificationStatus'
import { categoryIcon, categoryLabel, markAllRead, markRead, relativeTime, toneClass, type InboxItem } from './shared'

// Spec 23 section 10.1: bell with unread count and a dropdown of the latest
// 10, on every console. Brand colours come from the navy/teal CSS variables,
// which partner layouts override, so the bell follows partner branding.

type Props = {
  /** Where "View all notifications" goes, e.g. "/partner/notifications". */
  inboxHref: string
  /** "dark" for a white icon over a dark or transparent header. */
  tone?: 'light' | 'dark'
  /** Which edge of the button the panel lines up with. */
  /** 'left' is for console sidebars: opens rightwards once the sidebar shows (lg). */
  align?: 'left' | 'right'
  className?: string
}

export function NotificationBell({ inboxHref, tone = 'light', align = 'right', className }: Props) {
  const router = useRouter()
  const { unread, refresh } = useNotificationStatus()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<InboxItem[] | null>(null)
  const [error, setError] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications?limit=10', { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      const body = (await res.json()) as { items: InboxItem[] }
      setItems(body.items)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  // While open, refetch whenever Realtime reports a change.
  useEffect(() => {
    if (!open) return
    return useNotificationStore.subscribe((s, prev) => {
      if (s.version !== prev.version) void load()
    })
  }, [open, load])

  function toggle() {
    if (!open) void load()
    setOpen(!open)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  function close(focusButton = true) {
    setOpen(false)
    if (focusButton) buttonRef.current?.focus()
  }

  function onPanelKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const focusables = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[data-nav-item]') ?? [])
    if (!focusables.length) return
    e.preventDefault()
    const i = focusables.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % focusables.length : (i - 1 + focusables.length) % focusables.length
    focusables[next]?.focus()
  }

  async function openItem(item: InboxItem) {
    if (!item.read_at) {
      setItems((list) => list?.map((x) => (x.id === item.id ? { ...x, read_at: new Date().toISOString() } : x)) ?? null)
      void markRead(item.id).then(() => refresh())
    }
    close(false)
    if (item.action_url) router.push(item.action_url)
    else router.push(inboxHref)
  }

  async function onMarkAll() {
    setItems((list) => list?.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })) ?? null)
    await markAllRead()
    void refresh()
  }

  const badge = unread > 99 ? '99+' : String(unread)
  const label = unread ? `Notifications, ${unread} unread` : 'Notifications'

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="true"
        className={cn(
          'relative inline-flex h-10 w-10 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal',
          tone === 'dark' ? 'text-white hover:bg-white/10' : 'text-navy hover:bg-slate-100',
          open && (tone === 'dark' ? 'bg-white/10' : 'bg-slate-100'),
        )}
      >
        <Bell size={20} strokeWidth={1.8} aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-700 px-1 text-[11px] font-bold leading-none text-white"
          >
            {badge}
          </span>
        )}
      </button>

      {/* Announces count changes to screen readers (section 10.2.5). */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {unread ? `${unread} unread notification${unread === 1 ? '' : 's'}` : ''}
      </span>

      {open && (
        <div
          ref={panelRef}
          role="region"
          aria-label="Notifications"
          onKeyDown={onPanelKeyDown}
          className={cn(
            // Phones: pinned to the screen edges, wherever the bell sits. Larger: drops from the bell.
            'fixed inset-x-4 top-[4.5rem] z-[60] overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:mt-2 sm:w-[400px]',
            align === 'right' ? 'sm:right-0' : 'sm:right-0 lg:left-0 lg:right-auto',
          )}
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
            {unread > 0 && (
              <button
                type="button"
                data-nav-item
                onClick={onMarkAll}
                className="rounded px-1 py-1 text-xs font-medium text-teal hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
              >
                Mark all as read
              </button>
            )}
          </div>

          <div className="max-h-[min(480px,70vh)] overflow-y-auto">
            {error && <p className="px-4 py-6 text-center text-sm text-slate-500">Notifications couldn&apos;t load. Try again shortly.</p>}
            {!error && items === null && <p className="px-4 py-6 text-center text-sm text-slate-500">Loading…</p>}
            {!error && items?.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-slate-500">You&apos;re all caught up.</p>
            )}
            {items?.map((item) => {
              const Icon = categoryIcon(item.category)
              const unreadItem = !item.read_at
              return (
                <button
                  key={item.id}
                  type="button"
                  data-nav-item
                  onClick={() => openItem(item)}
                  className={cn(
                    'flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal',
                    unreadItem && 'bg-teal/5',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn('mt-1.5 h-2 w-2 flex-shrink-0 rounded-full', unreadItem ? 'bg-teal' : 'bg-transparent')}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className={cn('flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide', toneClass(item))}>
                      <Icon size={12} aria-hidden="true" />
                      {categoryLabel(item.category)}
                    </span>
                    <span className={cn('text-sm leading-snug text-slate-900', unreadItem ? 'font-semibold' : 'font-normal')}>
                      {item.title}
                      {item.collapse_count > 1 && <span className="ml-1 text-slate-500">({item.collapse_count})</span>}
                    </span>
                    <span className="text-xs text-slate-500">
                      {unreadItem && <span className="sr-only">Unread. </span>}
                      {relativeTime(item.created_at)}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>

          <Link
            href={inboxHref}
            data-nav-item
            onClick={() => close(false)}
            className="block px-4 py-3 text-center text-sm font-semibold text-navy hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal"
          >
            View all notifications
          </Link>
        </div>
      )}
    </div>
  )
}
