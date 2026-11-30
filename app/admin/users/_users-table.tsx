'use client'
import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { formatDistanceToNow } from 'date-fns'
import { Download, Search, ChevronRight } from 'lucide-react'
import type { DirectoryUser } from '@/lib/admin/directory'
import { ROLE_LABEL, RoleBadge } from '../_ui'

type Props = {
  users: DirectoryUser[]
  partners: { id: string; name: string }[]
  canManage: boolean
}

const SIM_FILTERS: Record<string, { label: string; test: (u: DirectoryUser) => boolean }> = {
  all: { label: 'Any simulation activity', test: () => true },
  results: { label: 'Has results', test: u => u.results > 0 },
  started_no_results: { label: 'Started, no results', test: u => u.sessions > 0 && u.results === 0 },
  never_started: { label: 'Never started', test: u => u.sessions === 0 },
}

const ACCESS_FILTERS: Record<string, { label: string; test: (u: DirectoryUser) => boolean }> = {
  all: { label: 'Any access status', test: () => true },
  active: { label: 'Active', test: u => !u.suspended },
  suspended: { label: 'Suspended', test: u => u.suspended },
  never_signed_in: { label: 'Never signed in', test: u => !u.lastSignInAt },
  unconfirmed: { label: 'Email unconfirmed', test: u => !u.emailConfirmed },
}

function ago(d: string | null) {
  return d ? formatDistanceToNow(new Date(d), { addSuffix: true }) : '—'
}

function toCsv(rows: DirectoryUser[]): string {
  const head = ['id', 'email', 'name', 'role', 'partner', 'created_at', 'last_sign_in_at', 'suspended', 'sessions', 'results', 'best_verdict', 'credentials', 'portfolio_slug']
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [head.join(','), ...rows.map(u => [
    u.id, u.email, u.fullName, u.role, u.partnerName, u.createdAt, u.lastSignInAt, u.suspended,
    u.sessions, u.results, u.bestVerdict, u.credentials, u.portfolioSlug,
  ].map(esc).join(','))].join('\n')
}

export function UsersTable({ users, partners }: Props) {
  const router = useRouter()
  const params = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [role, setRole] = useState(params.get('role') ?? 'all')
  const [sim, setSim] = useState(params.get('sim') ?? 'all')
  const [access, setAccess] = useState(params.get('access') ?? 'all')
  const [partner, setPartner] = useState(params.get('partner') ?? 'all')

  const roles = useMemo(() => [...new Set(users.map(u => u.role))].sort(), [users])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return users.filter(u =>
      (role === 'all' || u.role === role) &&
      (partner === 'all' || (partner === 'none' ? !u.partnerId : u.partnerId === partner)) &&
      (SIM_FILTERS[sim] ?? SIM_FILTERS.all).test(u) &&
      (ACCESS_FILTERS[access] ?? ACCESS_FILTERS.all).test(u) &&
      (!needle || u.email.toLowerCase().includes(needle) || (u.fullName ?? '').toLowerCase().includes(needle) || u.id === needle),
    )
  }, [users, q, role, sim, access, partner])

  function exportCsv() {
    const blob = new Blob([toCsv(filtered)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `users-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const select = 'rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal/40'

  return (
    <div className="rounded-2xl bg-white overflow-hidden" style={{ border: '1px solid #e4eaf3' }}>
      <div className="p-4 flex flex-wrap items-center gap-2" style={{ borderBottom: '1px solid #eef2f7' }}>
        <label className="relative flex-1 min-w-[220px]">
          <span className="sr-only">Search users</span>
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search name, email or user ID"
            className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal/40"
            data-testid="users-search"
          />
        </label>
        <select aria-label="Filter by role" value={role} onChange={e => setRole(e.target.value)} className={select} data-testid="filter-role">
          <option value="all">All roles</option>
          {roles.map(r => <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>)}
        </select>
        <select aria-label="Filter by simulation activity" value={sim} onChange={e => setSim(e.target.value)} className={select} data-testid="filter-sim">
          {Object.entries(SIM_FILTERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select aria-label="Filter by access" value={access} onChange={e => setAccess(e.target.value)} className={select} data-testid="filter-access">
          {Object.entries(ACCESS_FILTERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select aria-label="Filter by partner" value={partner} onChange={e => setPartner(e.target.value)} className={select}>
          <option value="all">All partners</option>
          <option value="none">No partner</option>
          {partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Download size={14} /> Export CSV
        </button>
      </div>

      <div className="px-4 py-2 text-xs text-slate-500" data-testid="users-count">
        Showing {filtered.length} of {users.length} users
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500" style={{ backgroundColor: '#f8fafd', borderBottom: '1px solid #eef2f7' }}>
              <th className="px-4 py-2.5">User</th>
              <th className="px-4 py-2.5">Role</th>
              <th className="px-4 py-2.5">Partner</th>
              <th className="px-4 py-2.5 text-right">Simulations</th>
              <th className="px-4 py-2.5 text-right">Results</th>
              <th className="px-4 py-2.5">Best verdict</th>
              <th className="px-4 py-2.5">Last sign-in</th>
              <th className="px-4 py-2.5">Joined</th>
              <th className="px-4 py-2.5"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">No users match these filters.</td></tr>
            )}
            {filtered.map(u => (
              <tr
                key={u.id}
                className="border-b border-slate-100 hover:bg-[#f8fafd] cursor-pointer"
                onClick={() => router.push(`/admin/users/${u.id}`)}
                data-testid="user-row"
              >
                <td className="px-4 py-2.5 max-w-[260px]">
                  <Link href={`/admin/users/${u.id}`} className="block" onClick={e => e.stopPropagation()}>
                    <div className="font-medium text-navy truncate">{u.fullName || u.email.split('@')[0]}</div>
                    <div className="text-xs text-slate-500 truncate">{u.email}</div>
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <RoleBadge role={u.role} />
                    {u.suspended && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full border bg-red-50 border-red-200 text-red-700">Suspended</span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-2.5 text-slate-600 truncate max-w-[160px]">{u.partnerName ?? '—'}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{u.sessions}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{u.results}</td>
                <td className="px-4 py-2.5 text-slate-600">{u.bestVerdict ?? '—'}</td>
                <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{u.lastSignInAt ? ago(u.lastSignInAt) : 'Never'}</td>
                <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{ago(u.createdAt)}</td>
                <td className="px-4 py-2.5 text-slate-300"><ChevronRight size={14} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
