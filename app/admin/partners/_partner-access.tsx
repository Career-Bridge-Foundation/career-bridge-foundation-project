'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Dialog } from '@/components/ui'

type Props = { partnerId: string; partnerName: string; status: string; staff: number | null }

/**
 * Suspend / restore / delete a partner org. Suspend is the "revoke all
 * access" switch and is fully reversible; delete is permanent and, when the
 * partner has candidate or financial history, needs a second explicit
 * "delete with history" confirmation (the API refuses otherwise).
 */
export function PartnerAccess({ partnerId, partnerName, status, staff }: Props) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<null | 'suspend' | 'delete'>(null)
  const [blockedBy, setBlockedBy] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const suspended = status === 'suspended'

  async function setAccess(action: 'suspend' | 'restore') {
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/partners/${partnerId}/access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Request failed')
      if (json.failures?.length) {
        toast.warning(`Done, with issues: ${json.failures.join('; ')}`)
      } else if (action === 'suspend') {
        toast.success(`${partnerName} suspended — ${json.affectedUsers} staff login${json.affectedUsers === 1 ? '' : 's'} revoked`)
      } else {
        toast.success(`${partnerName} restored`)
      }
      setDialog(null)
      router.refresh()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(purgeHistory: boolean) {
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/partners/${partnerId}${purgeHistory ? '?purgeHistory=1' : ''}`, { method: 'DELETE' })
      const json = await res.json().catch(() => ({}))
      if (res.status === 409) {
        setBlockedBy(json.error)
        return
      }
      if (!res.ok) throw new Error(json.error ?? 'Request failed')
      if (json.failures?.length) toast.warning(`Deleted, with issues: ${json.failures.join('; ')}`)
      else toast.success(`${partnerName} deleted`)
      setDialog(null)
      router.refresh()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const confirmed = typed.trim() === partnerName.trim()
  const staffText = staff === null ? 'all partner/mentor logins' : `${staff} partner/mentor login${staff === 1 ? '' : 's'}`

  return (
    <div className="space-y-4 max-w-xl">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">{suspended ? 'Access is revoked' : 'Revoke all access'}</h3>
        <p className="text-xs text-slate-600 mt-1">
          {suspended
            ? 'This partner is suspended: staff cannot sign in, API keys are rejected, the subdomain shows default branding and pending invites have expired.'
            : `Suspends the organisation: signs out and blocks ${staffText}, rejects its API keys, turns off its subdomain branding and expires pending invites. Candidates keep their accounts and results. Reversible.`}
        </p>
        {suspended ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setAccess('restore')}
            className="mt-3 rounded-md border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
          >
            {busy ? 'Restoring…' : 'Restore access'}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setDialog('suspend')}
            className="mt-3 rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40"
          >
            Suspend partner
          </button>
        )}
      </div>

      <div className="rounded-lg border border-red-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-red-700">Delete partner</h3>
        <p className="text-xs text-slate-600 mt-1">
          Permanently removes the organisation and its configuration (invites, API keys, codes, allocations, terms).
          Staff become ordinary candidate accounts. Cannot be undone.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => { setTyped(''); setBlockedBy(null); setDialog('delete') }}
          className="mt-3 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
        >
          Delete partner
        </button>
      </div>

      <Dialog open={dialog === 'suspend'} onClose={() => setDialog(null)}>
        <h3 className="font-semibold text-navy">Suspend {partnerName}?</h3>
        <p className="text-sm text-slate-600 mt-2">
          All of their staff are signed out immediately and the organisation loses all access until you restore it.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setAccess('suspend')}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {busy ? 'Suspending…' : 'Suspend partner'}
          </button>
        </div>
      </Dialog>

      <Dialog open={dialog === 'delete'} onClose={() => setDialog(null)}>
        <h3 className="font-semibold text-navy">Delete {partnerName} permanently?</h3>
        {blockedBy ? (
          <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800" data-testid="partner-delete-blocked">
            {blockedBy}
            <p className="mt-2 text-xs">
              Deleting with history also removes those candidates&apos; entitlements, credits and payment records from this
              partner. Candidate accounts, results and credentials are kept.
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-600 mt-2">This cannot be undone. If you just want to cut off access, suspend instead.</p>
        )}
        <label className="block mt-4">
          <span className="text-xs text-slate-500">
            Type <span className="font-mono text-navy">{partnerName}</span> to confirm
          </span>
          <input
            value={typed}
            onChange={e => setTyped(e.target.value)}
            data-testid="confirm-partner-delete"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal/40"
          />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setDialog(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button>
          <button
            type="button"
            disabled={!confirmed || busy}
            onClick={() => remove(!!blockedBy)}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {busy ? 'Deleting…' : blockedBy ? 'Delete with history' : 'Delete permanently'}
          </button>
        </div>
      </Dialog>
    </div>
  )
}
