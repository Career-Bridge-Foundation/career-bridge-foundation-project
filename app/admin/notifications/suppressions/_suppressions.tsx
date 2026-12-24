'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'

// Spec 23 section 9.3.5: view and lift suppressions, with a recorded reason.
// Addresses are stored as hashes, so look one up by typing it in.

type Suppression = {
  id: string
  email_hash: string
  scope: 'global' | 'category' | 'requester'
  category: string | null
  reason: string
  created_at: string
  lifted_at: string | null
  lifted_reason: string | null
}

const REASON_LABEL: Record<string, string> = {
  hard_bounce: 'Hard bounce',
  complaint: 'Spam complaint',
  unsubscribe: 'Unsubscribed',
  manual: 'Manual',
  account_deleted: 'Account deleted',
}

export function Suppressions() {
  const [email, setEmail] = useState('')
  const [query, setQuery] = useState('')
  const [includeLifted, setIncludeLifted] = useState(false)
  const [items, setItems] = useState<Suppression[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lifting, setLifting] = useState<string | null>(null)
  const [reason, setReason] = useState('')

  const [reloads, setReloads] = useState(0)

  const fetchList = useCallback(async () => {
    const qs = new URLSearchParams()
    if (query) qs.set('email', query)
    if (includeLifted) qs.set('include', 'lifted')
    const res = await fetch(`/api/admin/notifications/suppressions?${qs}`, { cache: 'no-store' })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error ?? 'could not load suppressions')
    return body.items as Suppression[]
  }, [query, includeLifted])

  useEffect(() => {
    let cancelled = false
    fetchList()
      .then((list) => {
        if (cancelled) return
        setItems(list)
        setError(null)
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [fetchList, reloads])

  async function lift(id: string) {
    const res = await fetch('/api/admin/notifications/suppressions', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, reason }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(body.error ?? 'could not lift suppression')
      return
    }
    setLifting(null)
    setReason('')
    setLoading(true)
    setReloads((n) => n + 1)
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">Email suppressions</h1>
          <p className="mt-1 text-sm text-slate-500">
            Addresses we no longer email. Hard bounces block all email, required included. Complaints block everything
            optional. Unsubscribes block one category.
          </p>
        </div>
        <Link href="/admin/notifications/deliveries" className="text-sm font-medium text-navy underline underline-offset-2">
          Delivery log
        </Link>
      </div>

      <form
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
        onSubmit={(e) => {
          e.preventDefault()
          setLoading(true)
          setQuery(email.trim())
        }}
      >
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Look up an address
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="person@example.com"
            className="min-h-10 w-72 rounded-lg border border-slate-300 px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
          />
        </label>
        <button type="submit" className="min-h-10 rounded-lg bg-navy px-4 text-sm font-semibold text-white hover:opacity-90">
          Search
        </button>
        <label className="flex min-h-10 items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={includeLifted} onChange={(e) => {
              setLoading(true)
              setIncludeLifted(e.target.checked)
            }} className="h-4 w-4" />
          Include lifted
        </label>
      </form>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Since</th>
              <th scope="col" className="px-4 py-3 font-semibold">Address hash</th>
              <th scope="col" className="px-4 py-3 font-semibold">Reason</th>
              <th scope="col" className="px-4 py-3 font-semibold">Scope</th>
              <th scope="col" className="px-4 py-3 font-semibold"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id} className="border-t border-slate-100 align-top">
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{new Date(s.created_at).toLocaleDateString('en-GB')}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-700">{s.email_hash.slice(0, 16)}…</td>
                <td className="px-4 py-3 text-slate-800">{REASON_LABEL[s.reason] ?? s.reason}</td>
                <td className="px-4 py-3 text-slate-600">{s.scope === 'category' ? `Category: ${s.category}` : s.scope}</td>
                <td className="px-4 py-3 text-right">
                  {s.lifted_at ? (
                    <span className="text-xs text-slate-500">Lifted: {s.lifted_reason}</span>
                  ) : lifting === s.id ? (
                    <form
                      className="flex flex-wrap items-center justify-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void lift(s.id)
                      }}
                    >
                      <label className="sr-only" htmlFor={`reason-${s.id}`}>Reason for lifting</label>
                      <input
                        id={`reason-${s.id}`}
                        autoFocus
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Reason, e.g. address fixed"
                        className="min-h-9 w-56 rounded-lg border border-slate-300 px-2 text-xs"
                      />
                      <button type="submit" disabled={reason.trim().length < 3} className="min-h-9 rounded-lg bg-navy px-3 text-xs font-semibold text-white disabled:opacity-40">
                        Lift
                      </button>
                      <button type="button" onClick={() => setLifting(null)} className="min-h-9 px-2 text-xs text-slate-500">
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setLifting(s.id)
                        setReason('')
                      }}
                      className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Lift…
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!loading && !error && items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                  {query ? 'This address is not suppressed.' : 'No active suppressions.'}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">Loading…</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
