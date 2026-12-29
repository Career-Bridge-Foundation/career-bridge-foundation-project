'use client'

import { useState } from 'react'

export function UnsubscribeConfirm({
  token, label, isAccount, settingsHref,
}: { token: string; label: string; isAccount: boolean; settingsHref: string }) {
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)

  async function confirm() {
    setState('saving')
    setMessage(null)
    try {
      const res = await fetch('/api/unsubscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'Something went wrong. Please try again.')
      setState('done')
    } catch (err) {
      setState('error')
      setMessage(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    }
  }

  if (state === 'done') {
    return (
      <div role="status">
        <h1 className="text-xl font-bold text-navy">You&apos;re unsubscribed</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          You won&apos;t get {label.toLowerCase()} emails any more. Required emails about your account still reach you.
        </p>
        {isAccount && (
          <a href={settingsHref} className="mt-6 inline-block text-sm font-semibold text-navy underline underline-offset-2">
            Manage all notification settings
          </a>
        )}
      </div>
    )
  }

  return (
    <div>
      <h1 className="text-xl font-bold text-navy">Unsubscribe from {label.toLowerCase()} emails?</h1>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        You&apos;ll stop getting these emails. {isAccount ? 'They still appear in your notifications inbox. ' : ''}
        Required emails about your account aren&apos;t affected.
      </p>
      {message && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {message}
        </p>
      )}
      <button
        type="button"
        onClick={confirm}
        disabled={state === 'saving'}
        className="mt-6 min-h-11 w-full rounded-lg bg-navy px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
      >
        {state === 'saving' ? 'Unsubscribing…' : 'Unsubscribe'}
      </button>
      {isAccount && (
        <a href={settingsHref} className="mt-4 block text-center text-sm text-slate-600 underline underline-offset-2">
          Choose which emails you get instead
        </a>
      )}
    </div>
  )
}
