import React from 'react'
import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/permissions'
import { loadDirectory } from '@/lib/admin/directory'
import { PageHeader, StatTile, pct } from '../_ui'
import { UsersTable } from './_users-table'

export const dynamic = 'force-dynamic'

export default async function UsersPage() {
  let ctx
  try {
    ctx = await requireAdmin()
  } catch {
    redirect('/admin/simulations')
  }

  const { directory, partners } = await loadDirectory()
  const candidates = directory.filter(u => u.role === 'candidate')
  const withResults = candidates.filter(u => u.results > 0).length
  const startedNoResults = candidates.filter(u => u.sessions > 0 && u.results === 0).length
  const neverStarted = candidates.filter(u => u.sessions === 0).length
  const suspended = directory.filter(u => u.suspended).length
  const canManage = ctx.role === 'super_admin' || ctx.permissions.canManageUsers

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users"
        subtitle="Every account on the platform — candidates, partners, mentors and staff."
      />

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatTile label="Total users" value={directory.length} testId="users-total" />
        <StatTile label="Candidates" value={candidates.length} sub={`${directory.length - candidates.length} staff & partner accounts`} accent="#006FAD" />
        <StatTile label="With results" value={withResults} sub={`${pct(withResults, candidates.length)}% of candidates`} accent="#16a34a" />
        <StatTile label="Started, no result" value={startedNoResults} sub="In progress or awaiting evaluation" accent="#d97706" />
        <StatTile label="Never started" value={neverStarted} sub={`${pct(neverStarted, candidates.length)}% of candidates`} accent="#94a3b8" />
        <StatTile label="Suspended" value={suspended} sub="Access revoked" accent="#e11d48" />
      </div>

      <UsersTable
        users={directory}
        partners={partners.map(p => ({ id: p.id, name: p.name }))}
        canManage={canManage}
      />
    </div>
  )
}
