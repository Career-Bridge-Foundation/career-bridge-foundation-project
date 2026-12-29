'use client'

import { useEffect, useMemo, useState } from 'react'
import { Lock } from 'lucide-react'
import { cn } from '@/lib/cn'
import { PushDeviceSettings } from './PushDeviceSettings'

// Spec 23 section 8.1: the preference centre. One row per category the
// person's role can receive, one switch per channel. Mandatory cells are
// locked ("Required"). The push column appears once push is set up
// (Slice 5), with "Push on this device" above the table. Categories with a summary option get an email timing choice
// under the email switch: straight away, daily or weekly (Slice 3).

type Cell = { channel: 'in_app' | 'email' | 'push'; available: boolean; mandatory: boolean; enabled: boolean }
type Row = {
  category: string
  label: string
  description: string
  cells: Cell[]
  digestable: boolean
  digest: Digest
  partnerDisabled: boolean
}

type Digest = 'immediate' | 'daily' | 'weekly' | 'off'

const DIGEST_LABEL: Record<'immediate' | 'daily' | 'weekly', string> = {
  immediate: 'Straight away',
  daily: 'Daily summary',
  weekly: 'Weekly summary',
}

const CHANNEL_LABEL: Record<Cell['channel'], string> = { in_app: 'In-app', email: 'Email', push: 'Push' }

function Switch({
  checked, disabled, locked, label, onChange,
}: { checked: boolean; disabled?: boolean; locked?: boolean; label: string; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || locked}
      onClick={() => !(disabled || locked) && onChange()}
      className={cn(
        'relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2',
        checked ? (locked ? 'bg-teal/50' : 'bg-teal') : 'bg-slate-300',
        disabled || locked ? 'cursor-not-allowed' : 'cursor-pointer',
        disabled && 'opacity-50',
      )}
    >
      <span
        className="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform"
        style={{ transform: checked ? 'translateX(24px)' : 'translateX(4px)' }}
      />
    </button>
  )
}

function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

function timeZoneOptions(current: string | null): string[] {
  const fromIntl = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
  const base = fromIntl.length ? fromIntl : ['Europe/London', 'Africa/Lagos', 'America/New_York', 'Asia/Kolkata']
  return current && !base.includes(current) ? [current, ...base] : base
}

export function PreferenceCentre() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [initial, setInitial] = useState<string>('')
  const [timezone, setTimezone] = useState<string | null>(null)
  const [savedTimezone, setSavedTimezone] = useState<string | null>(null)
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [role, setRole] = useState<string | null>(null)
  // Bumped when push is turned on, which may switch categories on (staff).
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    fetch('/api/notifications/preferences', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((body: { rows: Row[]; timezone: string | null; role?: string }) => {
        setRows(body.rows)
        setInitial(JSON.stringify(body.rows))
        setSavedTimezone(body.timezone)
        setRole(body.role ?? null)
        // Pre-filled from the browser on first visit (section 8.1.5).
        setTimezone(body.timezone ?? browserTimeZone())
      })
      .catch(() => setStatus({ kind: 'error', text: 'Your settings couldn’t load. Refresh to try again.' }))
  }, [reloads])

  const tzOptions = useMemo(() => timeZoneOptions(timezone), [timezone])
  const channels = rows?.[0]?.cells.map((c) => c.channel) ?? ['in_app', 'email']
  const dirty = !!rows && (JSON.stringify(rows) !== initial || timezone !== savedTimezone)

  function flip(category: string, channel: Cell['channel']) {
    setStatus(null)
    setRows((list) =>
      list?.map((r) =>
        r.category !== category
          ? r
          : { ...r, cells: r.cells.map((c) => (c.channel === channel ? { ...c, enabled: !c.enabled } : c)) },
      ) ?? null,
    )
  }

  function setDigest(category: string, digest: Digest) {
    setStatus(null)
    setRows((list) => list?.map((r) => (r.category === category ? { ...r, digest } : r)) ?? null)
  }

  async function save() {
    if (!rows) return
    const before = JSON.parse(initial) as Row[]
    const updates = rows.flatMap((r) => {
      const was = before.find((b) => b.category === r.category)
      const digestChanged = r.digestable && was?.digest !== r.digest
      return r.cells
        .filter((c) => c.available && !c.mandatory)
        .filter((c) => was?.cells.find((b) => b.channel === c.channel)?.enabled !== c.enabled || (c.channel === 'email' && digestChanged))
        .map((c) => ({
          category: r.category,
          channel: c.channel,
          enabled: c.enabled,
          ...(c.channel === 'email' && r.digestable ? { digest: r.digest } : {}),
        }))
    })
    setSaving(true)
    setStatus(null)
    try {
      const res = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ updates, ...(timezone && timezone !== savedTimezone ? { timezone } : {}) }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'save failed')
      setInitial(JSON.stringify(rows))
      setSavedTimezone(timezone)
      setStatus({ kind: 'ok', text: 'Settings saved.' })
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Settings couldn’t be saved.' })
    } finally {
      setSaving(false)
    }
  }

  const hasPush = channels.includes('push')

  return (
    <div className="flex flex-col gap-6">
      {hasPush && role && (
        <PushDeviceSettings isStaff={role !== 'candidate'} onChanged={() => setReloads((n) => n + 1)} />
      )}
      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 text-left">
              <th scope="col" className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Category</th>
              {channels.map((ch) => (
                <th key={ch} scope="col" className="w-24 px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {CHANNEL_LABEL[ch]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!rows && (
              <tr>
                <td colSpan={channels.length + 1} className="px-5 py-8 text-center text-slate-500">
                  {status?.kind === 'error' ? status.text : 'Loading…'}
                </td>
              </tr>
            )}
            {rows?.map((r) => (
              <tr key={r.category} className="border-t border-slate-100 align-top">
                <th scope="row" className="px-5 py-4 text-left font-normal">
                  <span className="block text-[15px] font-semibold text-slate-900">{r.label}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-slate-500">{r.description}</span>
                  {r.partnerDisabled && (
                    <span className="mt-1 block text-xs font-medium text-amber-700">Switched off by your programme.</span>
                  )}
                </th>
                {r.cells.map((c) => (
                  <td key={c.channel} className="px-3 py-4">
                    {!c.available ? (
                      <span className="text-[13px] text-slate-400">
                        <span aria-hidden="true">None</span>
                        <span className="sr-only">{`${CHANNEL_LABEL[c.channel]} not available for ${r.label}`}</span>
                      </span>
                    ) : (
                      <div className="flex flex-col items-start gap-1">
                        <Switch
                          checked={c.mandatory || (c.enabled && !r.partnerDisabled)}
                          locked={c.mandatory}
                          disabled={!c.mandatory && r.partnerDisabled}
                          label={`${r.label}, ${CHANNEL_LABEL[c.channel]}${c.mandatory ? ', required' : ''}`}
                          onChange={() => flip(r.category, c.channel)}
                        />
                        {c.mandatory && (
                          <span className="flex items-center gap-1 text-[11px] text-slate-500">
                            <Lock size={10} aria-hidden="true" />
                            Required
                          </span>
                        )}
                        {c.channel === 'email' && r.digestable && c.enabled && !r.partnerDisabled && (
                          <select
                            value={r.digest === 'off' ? 'immediate' : r.digest}
                            onChange={(e) => setDigest(r.category, e.target.value as Digest)}
                            aria-label={`${r.label}, email timing`}
                            className="mt-1 rounded-md border border-slate-300 bg-white px-1.5 py-1 text-[12px] text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
                          >
                            {(Object.keys(DIGEST_LABEL) as (keyof typeof DIGEST_LABEL)[]).map((d) => (
                              <option key={d} value={d}>{DIGEST_LABEL[d]}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          Required settings are needed for your account: sign-in, security, terms and payment notices always reach you.
          {hasPush && ' Push is off for everything until you switch it on, and only reaches devices where you turned push on.'}
        </p>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">Timing</h2>
        <label className="mt-3 flex max-w-sm flex-col gap-1.5 text-sm font-medium text-slate-800">
          Your timezone
          <select
            value={timezone ?? ''}
            onChange={(e) => {
              setStatus(null)
              setTimezone(e.target.value || null)
            }}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
          >
            {!timezone && <option value="">Choose a timezone</option>}
            {tzOptions.map((tz) => (
              <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
            ))}
          </select>
        </label>
        <p className="mt-3 text-sm leading-relaxed text-slate-500">
          Quiet hours run from 21:00 to 08:00 in your timezone. Emails that aren’t urgent wait until 08:00, and daily summaries arrive at 08:00 (weekly ones on Monday). Security notices always arrive straight away.
        </p>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {status && rows && (
          <p role="status" className={cn('text-sm', status.kind === 'ok' ? 'text-teal' : 'text-red-700')}>
            {status.text}
          </p>
        )}
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving}
          className="min-h-11 rounded-lg bg-navy px-5 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
        >
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </div>
  )
}
