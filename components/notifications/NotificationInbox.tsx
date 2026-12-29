'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Archive, ArchiveRestore, Settings } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useNotificationStatus } from './useNotificationStatus'
import {
  categoryIcon, categoryLabel, groupLabel, markAllRead, markRead, relativeTime, setArchived, toneClass,
  type InboxItem,
} from './shared'

// Spec 23 section 10.1: the full inbox page on every console. Filters: All,
// Unread, by category, plus archived. Load more pages with a cursor.

type Filter = { key: string; label: string }

type Props = {
  /** Categories this role can receive, for the filter chips. */
  categories: Filter[]
  settingsHref: string
}

export function NotificationInbox({ categories, settingsHref }: Props) {
  const router = useRouter()
  const { unread, version, refresh } = useNotificationStatus()
  const [filter, setFilter] = useState('all')
  const [archived, setArchivedView] = useState(false)
  const [items, setItems] = useState<InboxItem[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchPage = useCallback(
    async (before: string | null) => {
      const qs = new URLSearchParams({ filter, limit: '20' })
      if (archived) qs.set('archived', '1')
      if (before) qs.set('before', before)
      const res = await fetch(`/api/notifications?${qs}`, { cache: 'no-store' })
      if (!res.ok) throw new Error('load failed')
      return (await res.json()) as { items: InboxItem[]; nextCursor: string | null }
    },
    [filter, archived],
  )

  // First page on filter change, and again when Realtime reports a change.
  useEffect(() => {
    let cancelled = false
    fetchPage(null)
      .then((page) => {
        if (cancelled) return
        setItems(page.items)
        setCursor(page.nextCursor)
        setError(null)
      })
      .catch(() => !cancelled && setError('Notifications couldn’t load. Try again shortly.'))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [fetchPage, version])

  async function loadMore() {
    if (!cursor) return
    setLoading(true)
    try {
      const page = await fetchPage(cursor)
      setItems((list) => [...list, ...page.items])
      setCursor(page.nextCursor)
    } catch {
      setError('More notifications couldn’t load.')
    } finally {
      setLoading(false)
    }
  }

  async function open(item: InboxItem) {
    if (!item.read_at) {
      setItems((list) => list.map((x) => (x.id === item.id ? { ...x, read_at: new Date().toISOString() } : x)))
      await markRead(item.id)
      void refresh()
    }
    if (item.action_url) router.push(item.action_url)
  }

  async function toggleArchive(item: InboxItem) {
    setItems((list) => list.filter((x) => x.id !== item.id))
    const ok = await setArchived(item.id, !archived)
    if (!ok) setError('That change couldn’t be saved.')
    void refresh()
  }

  async function onMarkAll() {
    setItems((list) => list.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })))
    await markAllRead()
    void refresh()
  }

  const chips: Filter[] = [
    { key: 'all', label: 'All' },
    { key: 'unread', label: unread ? `Unread (${unread})` : 'Unread' },
    ...categories,
  ]

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy">Notifications</h1>
          <p className="mt-1 text-sm text-slate-500">
            Items are kept for 180 days. Security and terms notices are kept for 13 months.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!archived && unread > 0 && (
            <button
              type="button"
              onClick={onMarkAll}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            >
              Mark all as read
            </button>
          )}
          <Link
            href={settingsHref}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy px-4 text-sm font-semibold text-white hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
          >
            <Settings size={16} aria-hidden="true" />
            Notification settings
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter notifications">
        {chips.map((c) => {
          const on = !archived && c.key === filter
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={on}
              onClick={() => {
                if (archived || c.key !== filter) setLoading(true)
                setArchivedView(false)
                setFilter(c.key)
              }}
              className={cn(
                'min-h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal',
                on ? 'border-navy bg-navy text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              {c.label}
            </button>
          )
        })}
        <button
          type="button"
          aria-pressed={archived}
          onClick={() => {
            if (!archived) setLoading(true)
            setFilter('all')
            setArchivedView(true)
          }}
          className={cn(
            'min-h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal',
            archived ? 'border-navy bg-navy text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
          )}
        >
          Archived
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <section aria-label="Notification list" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {items.map((item, i) => {
          const group = archived ? '' : groupLabel(item.created_at)
          const heading = group && (i === 0 || groupLabel(items[i - 1].created_at) !== group) ? group : null
          const Icon = categoryIcon(item.category)
          const unreadItem = !item.read_at
          return (
            <div key={item.id}>
              {heading && (
                <h2 className="border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {heading}
                </h2>
              )}
              <div className={cn('flex items-start gap-3.5 border-b border-slate-100 px-5 py-4', unreadItem && 'bg-teal/5')}>
                <span aria-hidden="true" className={cn('mt-2 h-2 w-2 flex-shrink-0 rounded-full', unreadItem ? 'bg-teal' : 'bg-transparent')} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={cn('flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide', toneClass(item))}>
                    <Icon size={12} aria-hidden="true" />
                    {categoryLabel(item.category)}
                  </span>
                  <button
                    type="button"
                    onClick={() => open(item)}
                    className={cn(
                      'text-left text-[15px] leading-snug text-slate-900 hover:underline focus:outline-none focus-visible:underline focus-visible:ring-2 focus-visible:ring-teal rounded',
                      unreadItem ? 'font-semibold' : 'font-medium',
                    )}
                  >
                    {unreadItem && <span className="sr-only">Unread: </span>}
                    {item.title}
                    {item.collapse_count > 1 && <span className="ml-1 font-normal text-slate-500">({item.collapse_count})</span>}
                  </button>
                  {item.body && <p className="text-sm leading-relaxed text-slate-600">{item.body}</p>}
                  <span className="text-xs text-slate-500">{relativeTime(item.created_at)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleArchive(item)}
                  aria-label={archived ? `Restore: ${item.title}` : `Archive: ${item.title}`}
                  title={archived ? 'Restore' : 'Archive'}
                  className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
                >
                  {archived ? <ArchiveRestore size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>
          )
        })}

        {!loading && !error && items.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-slate-500">
            {archived ? 'Nothing archived.' : filter === 'unread' ? 'You’re all caught up.' : 'Nothing here yet.'}
          </p>
        )}
        {loading && <p className="px-5 py-6 text-center text-sm text-slate-500">Loading…</p>}
      </section>

      {cursor && !loading && (
        <button
          type="button"
          onClick={loadMore}
          className="self-center min-h-10 rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
        >
          Load more
        </button>
      )}
    </div>
  )
}
