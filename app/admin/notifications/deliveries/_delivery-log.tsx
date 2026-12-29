'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { RotateCcw } from 'lucide-react'
import { cn } from '@/lib/cn'

// Spec 23 section 16.1: every delivery with status, attempts and the last
// error, plus a resend button. Shows no email content (section 13.2.3).

type Delivery = {
  id: string
  recipient_user_id: string | null
  recipient_email: string | null
  event_key: string
  channel: string
  category: string
  mandatory: boolean
  retryable: boolean
  status: string
  attempt_count: number
  next_attempt_at: string | null
  last_error: string | null
  sender_domain: string | null
  created_at: string
  updated_at: string
}

type Filters = { status: string; event: string; email: string; userId: string }

const STATUSES = ['queued', 'scheduled', 'sending', 'sent', 'delivered', 'delayed', 'bounced', 'complained', 'failed', 'suppressed', 'skipped']
const RESENDABLE = ['failed', 'skipped', 'suppressed']

const STATUS_TONE: Record<string, string> = {
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  sent: 'bg-sky-50 text-sky-800 border-sky-200',
  queued: 'bg-slate-50 text-slate-700 border-slate-200',
  scheduled: 'bg-slate-50 text-slate-700 border-slate-200',
  sending: 'bg-slate-50 text-slate-700 border-slate-200',
  delayed: 'bg-amber-50 text-amber-800 border-amber-200',
  skipped: 'bg-slate-100 text-slate-600 border-slate-200',
  suppressed: 'bg-amber-50 text-amber-800 border-amber-200',
  bounced: 'bg-red-50 text-red-800 border-red-200',
  complained: 'bg-red-50 text-red-800 border-red-200',
  failed: 'bg-red-50 text-red-800 border-red-200',
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** embedded: one person's deliveries on their user page (section 16.1), so no
 *  heading, filters or recipient column. */
export function DeliveryLog({ events = [], initial, embedded = false }: { events?: { key: string; description: string }[]; initial: Filters; embedded?: boolean }) {
  const columns = embedded ? 6 : 7
  const [filters, setFilters] = useState<Filters>(initial)
  const [draft, setDraft] = useState<Filters>(initial)
  const [items, setItems] = useState<Delivery[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const fetchPage = useCallback(
    async (before: string | null) => {
      const qs = new URLSearchParams()
      for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v)
      if (before) qs.set('before', before)
      const res = await fetch(`/api/admin/notifications/deliveries?${qs}`, { cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'could not load deliveries')
      return body as { items: Delivery[]; nextCursor: string | null }
    },
    [filters],
  )

  useEffect(() => {
    let cancelled = false
    fetchPage(null)
      .then((p) => {
        if (cancelled) return
        setItems(p.items)
        setCursor(p.nextCursor)
        setError(null)
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [fetchPage])

  async function more() {
    if (!cursor) return
    setLoading(true)
    try {
      const p = await fetchPage(cursor)
      setItems((l) => [...l, ...p.items])
      setCursor(p.nextCursor)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function resend(d: Delivery) {
    setBusy(d.id)
    setNotice(null)
    try {
      const res = await fetch(`/api/admin/notifications/deliveries/${d.id}/resend`, { method: 'POST' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'resend failed')
      const status = body.outcome?.status as string
      setItems((l) => l.map((x) => (x.id === d.id ? { ...x, status, last_error: body.outcome?.error ?? null } : x)))
      setNotice(`Resend result: ${status}${body.outcome?.error ? ` (${body.outcome.error})` : ''}`)
    } catch (e) {
      setNotice((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const input = 'min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal'

  return (
    <div className={embedded ? 'flex flex-col gap-3' : 'mx-auto flex max-w-6xl flex-col gap-5'}>
      {!embedded && <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">Delivery log</h1>
          <p className="mt-1 text-sm text-slate-500">Every email and push attempt, newest first. Content is never stored or shown.</p>
        </div>
        <Link href="/admin/notifications/suppressions" className="text-sm font-medium text-navy underline underline-offset-2">
          Suppressions
        </Link>
      </div>}

      {!embedded && <form
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
        onSubmit={(e) => {
          e.preventDefault()
          setLoading(true)
          setFilters(draft)
        }}
      >
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Email
          <input className={input} type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} placeholder="person@example.com" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Event
          <select className={input} value={draft.event} onChange={(e) => setDraft({ ...draft, event: e.target.value })}>
            <option value="">All events</option>
            {events.map((ev) => (
              <option key={ev.key} value={ev.key} title={ev.description}>{ev.key}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Status
          <select className={input} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="min-h-10 rounded-lg bg-navy px-4 text-sm font-semibold text-white hover:opacity-90">
          Apply
        </button>
        {(filters.email || filters.event || filters.status || filters.userId) && (
          <button
            type="button"
            className="min-h-10 px-2 text-sm text-slate-500 hover:text-slate-800"
            onClick={() => {
              const empty = { status: '', event: '', email: '', userId: '' }
              setDraft(empty)
              setLoading(true)
              setFilters(empty)
            }}
          >
            Clear
          </button>
        )}
      </form>}

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">{notice}</p>}

      <div className={cn('overflow-x-auto bg-white', !embedded && 'rounded-xl border border-slate-200')}>
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Created</th>
              {!embedded && <th scope="col" className="px-4 py-3 font-semibold">Recipient</th>}
              <th scope="col" className="px-4 py-3 font-semibold">Event</th>
              <th scope="col" className="px-4 py-3 font-semibold">Status</th>
              <th scope="col" className="px-4 py-3 font-semibold">Attempts</th>
              <th scope="col" className="px-4 py-3 font-semibold">Last error</th>
              <th scope="col" className="px-4 py-3 font-semibold"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={d.id} className="border-t border-slate-100 align-top">
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{fmt(d.created_at)}</td>
                {!embedded && <td className="px-4 py-3">
                  {d.recipient_user_id ? (
                    <Link href={`/admin/users/${d.recipient_user_id}`} className="font-mono text-xs text-navy underline underline-offset-2">
                      {d.recipient_user_id.slice(0, 8)}…
                    </Link>
                  ) : (
                    <span className="text-slate-800">{d.recipient_email}</span>
                  )}
                </td>}
                <td className="px-4 py-3">
                  <span className="font-mono text-xs text-slate-800">{d.event_key}</span>
                  <span className="ml-2 text-xs text-slate-500">{d.channel}</span>
                  {d.mandatory && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">required</span>}
                </td>
                <td className="px-4 py-3">
                  <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', STATUS_TONE[d.status] ?? STATUS_TONE.queued)}>{d.status}</span>
                  {d.next_attempt_at && d.status === 'queued' && (
                    <span className="mt-1 block text-[11px] text-slate-500">retry {fmt(d.next_attempt_at)}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-600">{d.attempt_count}</td>
                <td className="max-w-xs px-4 py-3 text-xs text-slate-600 break-words">{d.last_error ?? ''}</td>
                <td className="px-4 py-3 text-right">
                  {RESENDABLE.includes(d.status) && d.retryable && (
                    <button
                      type="button"
                      onClick={() => resend(d)}
                      disabled={busy === d.id}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      {busy === d.id ? 'Sending…' : 'Resend'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!loading && !error && items.length === 0 && (
              <tr>
                <td colSpan={columns} className="px-4 py-10 text-center text-slate-500">{embedded ? 'No emails or push notifications yet.' : 'No deliveries match.'}</td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={columns} className="px-4 py-6 text-center text-slate-500">Loading…</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {cursor && !loading && (
        <button type="button" onClick={more} className="self-center min-h-10 rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Load more
        </button>
      )}
    </div>
  )
}
