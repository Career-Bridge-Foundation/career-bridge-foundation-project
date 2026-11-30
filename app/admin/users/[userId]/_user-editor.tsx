'use client'
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ShieldOff, ShieldCheck, Trash2 } from 'lucide-react'
import { Dialog } from '@/components/ui'
import { ROLE_LABEL } from '../../_ui'

type Props = {
  userId: string
  email: string
  fullName: string
  role: string
  partnerId: string | null
  partners: { id: string; name: string }[]
  suspended: boolean
  canManage: boolean
  canGrantSuperAdmin: boolean
  isSelf: boolean
}

const ROLES = ['candidate', 'partner', 'mentor', 'reviewer', 'content_developer', 'admin', 'super_admin']

async function call(userId: string, method: 'PATCH' | 'DELETE', body?: unknown) {
  const res = await fetch(`/api/admin/users/${userId}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
  return json
}

const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-navy focus:outline-none focus:ring-2 focus:ring-teal/40 disabled:bg-slate-50 disabled:text-slate-500'

export function UserEditor(props: Props) {
  const router = useRouter()
  const [fullName, setFullName] = useState(props.fullName)
  const [email, setEmail] = useState(props.email)
  const [role, setRole] = useState(props.role)
  const [partnerId, setPartnerId] = useState(props.partnerId ?? '')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<null | 'delete' | 'suspend'>(null)
  const [typed, setTyped] = useState('')

  const needsPartner = role === 'partner' || role === 'mentor'
  const dirty =
    fullName !== props.fullName || email !== props.email || role !== props.role ||
    (needsPartner && partnerId !== (props.partnerId ?? ''))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const body: Record<string, unknown> = {}
    if (fullName !== props.fullName) body.fullName = fullName
    if (email !== props.email) body.email = email
    if (role !== props.role || (needsPartner && partnerId !== (props.partnerId ?? ''))) {
      body.role = role
      body.partnerId = needsPartner ? partnerId || null : null
    }
    setBusy('save')
    try {
      await call(props.userId, 'PATCH', body)
      toast.success('User updated')
      router.refresh()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function setSuspended(suspended: boolean) {
    setBusy('access')
    try {
      await call(props.userId, 'PATCH', { suspended })
      toast.success(suspended ? 'Access revoked — the user has been signed out' : 'Access restored')
      setConfirm(null)
      router.refresh()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    setBusy('delete')
    try {
      await call(props.userId, 'DELETE')
      toast.success('User deleted')
      router.push('/admin/users')
      router.refresh()
    } catch (err) {
      toast.error((err as Error).message)
      setBusy(null)
    }
  }

  if (!props.canManage) {
    return (
      <aside className="rounded-2xl bg-white p-5 text-sm text-slate-600" style={{ border: '1px solid #e4eaf3' }}>
        {props.isSelf
          ? 'This is your own account. Ask another super admin to change your role or access.'
          : 'You can view this user but not edit them. Managing users needs the “Manage users” permission (or super admin for super admin accounts).'}
      </aside>
    )
  }

  return (
    <aside className="space-y-4">
      <form onSubmit={save} className="rounded-2xl bg-white p-5 space-y-3" style={{ border: '1px solid #e4eaf3' }} data-testid="user-edit-form">
        <h2 className="font-semibold text-sm text-navy">Edit user</h2>
        <label className="block">
          <span className="text-xs text-slate-500">Full name</span>
          <input className={input} value={fullName} onChange={e => setFullName(e.target.value)} name="fullName" />
        </label>
        <label className="block">
          <span className="text-xs text-slate-500">Email</span>
          <input className={input} type="email" value={email} onChange={e => setEmail(e.target.value)} name="email" />
        </label>
        <label className="block">
          <span className="text-xs text-slate-500">Role</span>
          <select className={input} value={role} onChange={e => setRole(e.target.value)} name="role">
            {ROLES.filter(r => r !== 'super_admin' || props.canGrantSuperAdmin || props.role === 'super_admin').map(r => (
              <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>
            ))}
          </select>
        </label>
        {needsPartner && (
          <label className="block">
            <span className="text-xs text-slate-500">Partner organisation</span>
            <select className={input} value={partnerId} onChange={e => setPartnerId(e.target.value)} name="partnerId" required>
              <option value="">Select a partner…</option>
              {props.partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        {role !== props.role && (
          <p className="text-xs text-slate-500">
            {role === 'candidate'
              ? 'Removes all staff/partner access. They keep their candidate data.'
              : `Grants ${ROLE_LABEL[role] ?? role} access with that role's default permissions. Takes effect on their next page load.`}
          </p>
        )}
        <button
          type="submit"
          disabled={!dirty || busy !== null}
          className="w-full rounded-lg bg-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {busy === 'save' ? 'Saving…' : 'Save changes'}
        </button>
      </form>

      <div className="rounded-2xl bg-white p-5 space-y-3" style={{ border: '1px solid #fecdd3' }}>
        <h2 className="font-semibold text-sm text-red-700">Access</h2>
        {props.suspended ? (
          <>
            <p className="text-xs text-slate-600">This account is suspended and cannot sign in.</p>
            <button
              type="button"
              onClick={() => setSuspended(false)}
              disabled={busy !== null}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
            >
              <ShieldCheck size={14} /> {busy === 'access' ? 'Restoring…' : 'Restore access'}
            </button>
          </>
        ) : (
          <>
            <p className="text-xs text-slate-600">Signs the user out everywhere and blocks sign-in. Reversible; all data is kept.</p>
            <button
              type="button"
              onClick={() => setConfirm('suspend')}
              disabled={busy !== null}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40"
            >
              <ShieldOff size={14} /> Revoke access
            </button>
          </>
        )}
        <div className="pt-3 border-t border-red-100">
          <p className="text-xs text-slate-600 mb-2">Permanently deletes the account with its sessions, results, portfolio and evidence. Cannot be undone.</p>
          <button
            type="button"
            onClick={() => { setTyped(''); setConfirm('delete') }}
            disabled={busy !== null}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40"
          >
            <Trash2 size={14} /> Delete user
          </button>
        </div>
      </div>

      <Dialog open={confirm === 'suspend'} onClose={() => setConfirm(null)}>
        <h3 className="font-semibold text-navy">Revoke access for {props.email}?</h3>
        <p className="text-sm text-slate-600 mt-2">They&apos;ll be signed out and unable to sign in until you restore access. Nothing is deleted.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirm(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={() => setSuspended(true)} disabled={busy !== null} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            {busy === 'access' ? 'Revoking…' : 'Revoke access'}
          </button>
        </div>
      </Dialog>

      <Dialog open={confirm === 'delete'} onClose={() => setConfirm(null)}>
        <h3 className="font-semibold text-navy">Delete {props.email} permanently?</h3>
        <p className="text-sm text-slate-600 mt-2">
          This removes the account and everything it owns. If you only want to stop them signing in, revoke access instead.
        </p>
        <label className="block mt-4">
          <span className="text-xs text-slate-500">Type <span className="font-mono text-navy">{props.email}</span> to confirm</span>
          <input className={input} value={typed} onChange={e => setTyped(e.target.value)} data-testid="confirm-delete-input" autoFocus />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirm(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button>
          <button
            type="button"
            onClick={remove}
            disabled={typed.trim().toLowerCase() !== props.email.toLowerCase() || busy !== null}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {busy === 'delete' ? 'Deleting…' : 'Delete permanently'}
          </button>
        </div>
      </Dialog>
    </aside>
  )
}
