'use client'
import type { PartnerSubadmin } from '@/lib/partners/teamMembers'
import { RemoveMemberButton } from './_remove-member-button'

function fmt(d: string | null): string {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Current sub-admins (partner-role users) of this org, with removal. */
export function SubadminsPanel({
  subadmins,
  currentUserId,
}: {
  subadmins: PartnerSubadmin[]
  currentUserId: string
}) {
  return (
    <div className="relative overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[440px] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3 font-medium">Sub-admin</th>
            <th className="px-4 py-3 font-medium">Since</th>
            <th className="px-4 py-3 font-medium text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {subadmins.map((s) => {
            const isMe = s.userId === currentUserId
            return (
              <tr key={s.userId}>
                <td className="px-4 py-3 text-slate-800">
                  {s.email ?? s.userId}
                  {isMe && <span className="ml-2 text-xs font-medium text-slate-500">(you)</span>}
                </td>
                <td className="px-4 py-3 text-slate-500">{fmt(s.grantedAt)}</td>
                <td className="px-4 py-3 text-right">
                  {!isMe && (
                    <RemoveMemberButton userId={s.userId} label={s.email ?? 'this sub-admin'} kind="sub-admin" />
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
