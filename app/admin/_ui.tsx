import React from 'react'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'

/**
 * Small server-safe building blocks shared by the Users, Analytics and
 * Partners admin pages. Brand: navy #003359, blue #006FAD, teal #4DC5D2.
 * Charts are single-series (one hue), so no legend; every mark carries a
 * native <title> tooltip and the underlying numbers are always printed.
 */

export const INK = '#003359'
export const INK_MUTED = 'rgba(0,51,89,0.5)'
export const BORDER = '#e4eaf3'

export const ROLE_LABEL: Record<string, string> = {
  candidate: 'Candidate',
  super_admin: 'Super Admin',
  admin: 'Admin',
  reviewer: 'Reviewer',
  content_developer: 'Content Dev',
  partner: 'Partner',
  mentor: 'Mentor',
}

export const ROLE_BADGE: Record<string, string> = {
  candidate: 'bg-slate-50 border-slate-200 text-slate-700',
  super_admin: 'bg-orange-50 border-orange-200 text-orange-700',
  admin: 'bg-blue-50 border-blue-200 text-blue-700',
  reviewer: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  content_developer: 'bg-violet-50 border-violet-200 text-violet-700',
  partner: 'bg-cyan-50 border-cyan-200 text-cyan-800',
  mentor: 'bg-indigo-50 border-indigo-200 text-indigo-700',
}

export function pct(n: number, d: number): number {
  return d > 0 ? Math.round((n / d) * 100) : 0
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="font-bold text-2xl tracking-tight" style={{ color: INK, letterSpacing: '-0.01em' }}>{title}</h1>
        {subtitle && <p className="text-sm mt-1" style={{ color: INK_MUTED }}>{subtitle}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </div>
  )
}

export function StatTile({
  label, value, sub, href, accent = '#4DC5D2', testId,
}: {
  label: string
  value: React.ReactNode
  sub?: React.ReactNode
  href?: string
  accent?: string
  testId?: string
}) {
  const body = (
    <div className="p-4">
      <div className="text-[10px] font-bold uppercase" style={{ color: 'rgba(0,51,89,0.45)', letterSpacing: '0.1em' }}>{label}</div>
      <div className="text-[1.75rem] font-bold leading-none mt-2 tabular-nums" style={{ color: INK, letterSpacing: '-0.02em' }} data-testid={testId}>
        {value}
      </div>
      {sub && <div className="text-xs mt-2" style={{ color: INK_MUTED }}>{sub}</div>}
    </div>
  )
  const style = { backgroundColor: '#fff', border: `1px solid ${BORDER}`, borderTop: `3px solid ${accent}`, boxShadow: '0 1px 4px rgba(0,51,89,0.05)' }
  return href
    ? <Link href={href} className="rounded-2xl block transition-all hover:-translate-y-0.5 hover:shadow-lg" style={style}>{body}</Link>
    : <div className="rounded-2xl" style={style}>{body}</div>
}

export function Section({
  title, action, children, className = '', id,
}: {
  title: string
  action?: { href: string; label: string }
  children: React.ReactNode
  className?: string
  id?: string
}) {
  return (
    <section id={id} className={`rounded-2xl overflow-hidden bg-white ${className}`} style={{ border: `1px solid ${BORDER}`, boxShadow: '0 1px 4px rgba(0,51,89,0.05)' }}>
      <div className="px-5 py-3.5 flex items-center justify-between" style={{ borderBottom: '1px solid #eef2f7' }}>
        <h2 className="font-semibold text-sm" style={{ color: INK }}>{title}</h2>
        {action && (
          <Link href={action.href} className="text-xs font-semibold flex items-center gap-1 hover:opacity-70" style={{ color: '#006FAD' }}>
            {action.label} <ArrowUpRight size={11} />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

/** Horizontal bar rows — label, bar, value (and optional % of a total). */
export function BarList({
  rows, total, color = '#006FAD', emptyText = 'No data yet',
}: {
  rows: { label: string; value: number; href?: string }[]
  total?: number
  color?: string
  emptyText?: string
}) {
  if (rows.length === 0 || rows.every(r => r.value === 0)) {
    return <p className="text-xs text-center py-6" style={{ color: INK_MUTED }}>{emptyText}</p>
  }
  const max = Math.max(...rows.map(r => r.value), 1)
  return (
    <ul className="space-y-3">
      {rows.map(r => {
        const label = r.href
          ? <Link href={r.href} className="hover:underline">{r.label}</Link>
          : r.label
        return (
          <li key={r.label} title={`${r.label}: ${r.value}${total ? ` (${pct(r.value, total)}%)` : ''}`}>
            <div className="flex justify-between items-baseline text-xs mb-1 gap-3">
              <span className="truncate" style={{ color: 'rgba(0,51,89,0.75)' }}>{label}</span>
              <span className="font-semibold tabular-nums shrink-0" style={{ color: INK }}>
                {r.value}
                {total ? <span className="font-normal ml-1" style={{ color: INK_MUTED }}>({pct(r.value, total)}%)</span> : null}
              </span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: '#eef2f7' }}>
              <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, backgroundColor: color, minWidth: r.value > 0 ? 4 : 0 }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Daily column chart (single series) with hover tooltips per day. */
export function DailyColumns({
  data, color = '#006FAD', label,
}: {
  data: { date: string; value: number }[]
  color?: string
  label: string
}) {
  const max = Math.max(...data.map(d => d.value), 1)
  const total = data.reduce((a, d) => a + d.value, 0)
  const W = 600, H = 150, gap = 2
  const bw = W / data.length - gap
  const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H + 26}`} className="w-full" role="img" aria-label={`${label}: ${total} in the last ${data.length} days`}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="#dbe3ee" strokeWidth={1} />
        {data.map((d, i) => {
          const h = d.value === 0 ? 0 : Math.max((d.value / max) * (H - 26), 3)
          const x = i * (bw + gap)
          return (
            <g key={d.date}>
              <title>{`${fmt(d.date)}: ${d.value} ${label.toLowerCase()}`}</title>
              {/* generous hit target */}
              <rect x={x} y={0} width={bw + gap} height={H} fill="transparent" />
              {h > 0 && <rect x={x} y={H - h} width={bw} height={h} rx={Math.min(3, bw / 2)} fill={color} className="hover:opacity-75" />}
            </g>
          )
        })}
        <text x={0} y={H + 22} fontSize="18" fill={INK} opacity={0.55}>{fmt(data[0].date)}</text>
        <text x={W} y={H + 22} fontSize="18" fill={INK} opacity={0.55} textAnchor="end">{fmt(data[data.length - 1].date)}</text>
        <text x={W} y={16} fontSize="18" fill={INK} opacity={0.55} textAnchor="end">peak {max}</text>
      </svg>
      <figcaption className="text-xs mt-1" style={{ color: INK_MUTED }}>
        <span className="font-semibold" style={{ color: INK }}>{total}</span> {label.toLowerCase()} in the last {data.length} days
      </figcaption>
    </figure>
  )
}

export function RoleBadge({ role }: { role: string }) {
  return (
    <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border whitespace-nowrap ${ROLE_BADGE[role] ?? ROLE_BADGE.candidate}`}>
      {ROLE_LABEL[role] ?? role}
    </span>
  )
}

export function money(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100)
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`
  }
}
