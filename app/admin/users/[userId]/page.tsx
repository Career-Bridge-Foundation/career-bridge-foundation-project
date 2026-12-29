import React from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { format, formatDistanceToNow } from 'date-fns'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { requireAdmin } from '@/lib/auth/permissions'
import { supabaseServer } from '@/lib/supabase/server'
import { isBanned } from '@/lib/admin/directory'
import { RoleBadge, Section, StatTile, INK_MUTED } from '../../_ui'
import { UserEditor } from './_user-editor'
import { DeliveryLog } from '../../notifications/deliveries/_delivery-log'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function UserDetailPage({ params }: { params: Promise<{ userId: string }> }) {
  let ctx
  try {
    ctx = await requireAdmin()
  } catch {
    redirect('/admin/simulations')
  }
  const { userId } = await params
  if (!UUID.test(userId)) notFound()

  const { data: authData } = await supabaseServer.auth.admin.getUserById(userId)
  const user = authData?.user
  if (!user) notFound()

  const [roleRes, profileRes, portfolioRes, sessionsRes, resultsRes, credsRes, partnersRes, simsRes, inboxRes] = await Promise.all([
    supabaseServer.from('user_roles').select('role, partner_id, created_at, granted_by').eq('user_id', userId).maybeSingle(),
    supabaseServer.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
    supabaseServer.from('portfolio_profiles').select('id, slug, is_public, country, provisioned_by_partner').eq('user_id', userId).maybeSingle(),
    supabaseServer.from('simulation_sessions').select('id, simulation_slug, status, started_at, submitted_at').eq('user_id', userId).order('started_at', { ascending: false }),
    supabaseServer.from('evaluation_results').select('id, session_id, simulation_slug, verdict_band, overall_score, evaluated_at').eq('user_id', userId).order('evaluated_at', { ascending: false }),
    supabaseServer.from('credential_issuances').select('id, simulation_id, status, issued_at, certifier_credential_url').eq('candidate_user_id', userId),
    supabaseServer.from('partners').select('id, name, status').order('name'),
    supabaseServer.from('simulations').select('slug, title'),
    // Spec 23 16.1 and 13.2.3: which notifications and when, never their text.
    supabaseServer.from('notifications').select('id, event_key, created_at, read_at').eq('recipient_user_id', userId).order('created_at', { ascending: false }).limit(20),
  ])

  const portfolio = portfolioRes.data
  let credits: number | null = null
  let entitlements: { discipline: string; partner: string | null; revoked: boolean }[] = []
  if (portfolio) {
    const [ledgerRes, entRes] = await Promise.all([
      supabaseServer.from('credit_ledger').select('delta').eq('candidate_id', portfolio.id),
      supabaseServer.from('candidate_entitlements').select('discipline, granted_by_partner, revoked_at').eq('candidate_id', portfolio.id),
    ])
    credits = (ledgerRes.data ?? []).reduce((a, l) => a + (l.delta as number), 0)
    const pName = new Map((partnersRes.data ?? []).map(p => [p.id, p.name]))
    entitlements = (entRes.data ?? []).map(e => ({
      discipline: e.discipline as string,
      partner: pName.get(e.granted_by_partner as string) ?? null,
      revoked: !!e.revoked_at,
    }))
  }

  const role = (roleRes.data?.role as string | undefined) ?? 'candidate'
  const partners = partnersRes.data ?? []
  const partnerId = (roleRes.data?.partner_id as string | null) ?? portfolio?.provisioned_by_partner ?? null
  const partnerName = partners.find(p => p.id === partnerId)?.name ?? null
  const fullName = profileRes.data?.full_name ?? (user.user_metadata?.full_name as string | undefined) ?? null
  const sessions = sessionsRes.data ?? []
  const results = resultsRes.data ?? []
  const titleBy = new Map((simsRes.data ?? []).map(s => [s.slug, s.title ?? s.slug]))
  const resultBySession = new Map(results.map(r => [r.session_id, r]))
  const suspended = isBanned(user)
  const meta = (user.app_metadata ?? {}) as { suspended_via_partner?: string | null }
  const canManage = (ctx.role === 'super_admin' || ctx.permissions.canManageUsers)
    && ctx.userId !== userId
    && (role !== 'super_admin' || ctx.role === 'super_admin')

  return (
    <div className="space-y-5 max-w-5xl">
      <Link href="/admin/users" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy">
        <ArrowLeft size={14} /> All users
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-bold text-2xl tracking-tight text-navy truncate" data-testid="user-name">{fullName || user.email}</h1>
          <p className="text-sm mt-1 text-slate-500 truncate">{user.email}</p>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <RoleBadge role={role} />
            {partnerName && <span className="text-xs text-slate-600">· {partnerName}</span>}
            {suspended ? (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full border bg-red-50 border-red-200 text-red-700" data-testid="user-status">
                Suspended{meta.suspended_via_partner ? ' (partner suspended)' : ''}
              </span>
            ) : (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full border bg-emerald-50 border-emerald-200 text-emerald-700" data-testid="user-status">Active</span>
            )}
            {!user.email_confirmed_at && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full border bg-amber-50 border-amber-200 text-amber-700">Email unconfirmed</span>
            )}
          </div>
        </div>
        {portfolio?.slug && (
          <Link href={`/portfolio/${portfolio.slug}`} target="_blank" className="inline-flex items-center gap-1.5 text-sm font-medium text-blue hover:underline">
            View portfolio <ExternalLink size={13} />
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Simulations started" value={sessions.length} sub={`${sessions.filter(s => s.status === 'in_progress').length} in progress`} />
        <StatTile label="Results" value={results.length} accent="#16a34a" sub={results[0]?.verdict_band ? `Latest: ${results[0].verdict_band}` : 'No results yet'} />
        <StatTile label="Credentials" value={(credsRes.data ?? []).length} accent="#006FAD" />
        <StatTile label="Credit balance" value={credits ?? '—'} accent="#94a3b8" sub={portfolio ? undefined : 'No portfolio'} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start">
        <div className="space-y-4">
          <Section title={`Simulations (${sessions.length})`}>
            {sessions.length === 0 ? (
              <p className="px-5 py-8 text-sm text-center" style={{ color: INK_MUTED }}>This user hasn&apos;t started a simulation.</p>
            ) : (
              <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-[#f8fafd]">
                    <th className="px-5 py-2">Simulation</th><th className="px-5 py-2">Status</th><th className="px-5 py-2">Verdict</th><th className="px-5 py-2 text-right">Score</th><th className="px-5 py-2">Started</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map(s => {
                    const r = resultBySession.get(s.id)
                    return (
                      <tr key={s.id} className="border-t border-slate-100">
                        <td className="px-5 py-2.5 text-navy">{titleBy.get(s.simulation_slug) ?? s.simulation_slug}</td>
                        <td className="px-5 py-2.5 text-slate-600 capitalize">{String(s.status).replace('_', ' ')}</td>
                        <td className="px-5 py-2.5 text-slate-700">{r?.verdict_band ?? '—'}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{r?.overall_score ?? '—'}</td>
                        <td className="px-5 py-2.5 text-slate-500 whitespace-nowrap">{s.started_at ? format(new Date(s.started_at), 'd MMM yyyy') : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table></div>
            )}
          </Section>

          {entitlements.length > 0 && (
            <Section title="Discipline access">
              <ul className="divide-y divide-slate-100">
                {entitlements.map((e, i) => (
                  <li key={i} className="px-5 py-2.5 text-sm flex justify-between">
                    <span className="text-navy capitalize">{e.discipline.replace(/-/g, ' ')}</span>
                    <span className={e.revoked ? 'text-red-600' : 'text-slate-500'}>{e.partner ?? 'Unknown partner'}{e.revoked ? ' · revoked' : ''}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Account">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 text-sm">
              <div><dt className="text-xs text-slate-500">User ID</dt><dd className="font-mono text-xs text-navy break-all">{user.id}</dd></div>
              <div><dt className="text-xs text-slate-500">Joined</dt><dd className="text-navy">{format(new Date(user.created_at), 'd MMM yyyy, HH:mm')}</dd></div>
              <div><dt className="text-xs text-slate-500">Last sign-in</dt><dd className="text-navy">{user.last_sign_in_at ? formatDistanceToNow(new Date(user.last_sign_in_at), { addSuffix: true }) : 'Never'}</dd></div>
              <div><dt className="text-xs text-slate-500">Sign-in method</dt><dd className="text-navy capitalize">{(user.app_metadata?.providers as string[] | undefined)?.join(', ') ?? user.app_metadata?.provider ?? 'email'}</dd></div>
              <div><dt className="text-xs text-slate-500">Country</dt><dd className="text-navy">{portfolio?.country ?? '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">Portfolio</dt><dd className="text-navy">{portfolio ? (portfolio.is_public ? 'Public' : 'Private') : 'None'}</dd></div>
            </dl>
          </Section>
        </div>

        <UserEditor
          userId={user.id}
          email={user.email ?? ''}
          fullName={fullName ?? ''}
          role={role}
          partnerId={partnerId}
          partners={partners.map(p => ({ id: p.id, name: p.name }))}
          suspended={suspended}
          canManage={canManage}
          canGrantSuperAdmin={ctx.role === 'super_admin'}
          isSelf={ctx.userId === userId}
        />
      </div>

      <Section title="Emails and push" action={{ href: `/admin/notifications/deliveries?userId=${userId}`, label: 'Filter in the delivery log' }}>
        <DeliveryLog embedded initial={{ status: '', event: '', email: '', userId }} />
      </Section>

      <Section title="In-app notifications (latest 20)">
        {inboxRes.error ? (
          <p className="px-5 py-8 text-center text-sm text-red-700">Couldn&apos;t load in-app notifications.</p>
        ) : (inboxRes.data ?? []).length === 0 ? (
          <p className="px-5 py-8 text-sm text-center" style={{ color: INK_MUTED }}>No in-app notifications yet.</p>
        ) : (
          <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-[#f8fafd]">
                <th scope="col" className="px-5 py-2">Event</th><th scope="col" className="px-5 py-2">Created</th><th scope="col" className="px-5 py-2">Read</th>
              </tr>
            </thead>
            <tbody>
              {(inboxRes.data ?? []).map(n => (
                <tr key={n.id as string} className="border-t border-slate-100">
                  <td className="px-5 py-2.5 font-mono text-xs text-navy">{n.event_key as string}</td>
                  <td className="px-5 py-2.5 text-slate-600 whitespace-nowrap">{format(new Date(n.created_at as string), 'd MMM yyyy, HH:mm')}</td>
                  <td className="px-5 py-2.5 text-slate-600 whitespace-nowrap">{n.read_at ? format(new Date(n.read_at as string), 'd MMM yyyy, HH:mm') : 'Unread'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Section>
    </div>
  )
}
