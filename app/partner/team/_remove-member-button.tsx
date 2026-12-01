'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Dialog } from '@/components/ui'

/**
 * Remove a sub-admin or mentor from this organisation, behind a confirm
 * dialog. They keep their Career Bridge account as a candidate.
 */
export function RemoveMemberButton({
  userId,
  label,
  kind,
}: {
  userId: string
  label: string
  kind: 'sub-admin' | 'mentor'
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/partner/team/${userId}`, { method: 'DELETE' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Something went wrong.')
      if (json.failures?.length) {
        // Access is already removed; surface the bookkeeping steps that didn't finish.
        console.warn('[remove team member] completed with issues', json.failures)
      }
      setOpen(false)
      router.refresh()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(null); setOpen(true) }}
        className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
      >
        Remove {kind}
      </button>

      <Dialog open={open} onClose={() => !busy && setOpen(false)}>
        <h3 className="font-semibold text-navy">Remove {label}?</h3>
        <p className="mt-2 text-sm text-slate-600">
          {kind === 'mentor'
            ? 'They lose mentor access straight away, and their discipline grants and candidate assignments are revoked.'
            : 'They lose access to your partner console straight away.'}{' '}
          Their Career Bridge account is kept as a normal candidate account. You can add them again later.
        </p>
        {error && (
          <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={busy}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {busy ? 'Removing…' : `Remove ${kind}`}
          </button>
        </div>
      </Dialog>
    </>
  )
}
