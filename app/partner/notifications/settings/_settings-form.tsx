'use client'

import { useMemo, useState } from 'react'
import { cn } from '@/lib/cn'

export type ProgrammeSettings = {
  disabledCategories: string[]
  reminderPreset: 'standard' | 'light' | 'off'
  allocationThresholds: number[]
  opsRecipientUserIds: string[]
}

type Admin = { userId: string; name: string | null; email: string | null; isYou: boolean }

const PRESETS: { value: ProgrammeSettings['reminderPreset']; label: string; description: string }[] = [
  { value: 'standard', label: 'Standard', description: 'Two reminders: unused credits after 3 and 10 days, an unfinished simulation after 2 and 7 days.' },
  { value: 'light', label: 'Light', description: 'One reminder only: unused credits after 10 days, an unfinished simulation after 7 days.' },
  { value: 'off', label: 'Off', description: 'No reminders about unused credits or unfinished simulations.' },
]

const SWITCHABLE: { key: string; label: string; description: string }[] = [
  { key: 'reminders', label: 'Reminders', description: 'Nudges about unused credits and unfinished simulations.' },
  { key: 'portfolio_sharing', label: 'Portfolio sharing', description: 'Prompts to share a portfolio once there is evidence to show.' },
]

/** "20, 10" -> [20, 10]; null if anything is invalid. */
function parseThresholds(text: string): number[] | null {
  const parts = text.split(/[,\s]+/).filter(Boolean)
  if (parts.length > 5) return null
  const nums = parts.map((p) => Number(p.replace('%', '')))
  if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 99)) return null
  return [...new Set(nums)].sort((a, b) => b - a)
}

export function SettingsForm({ initial, admins }: { initial: ProgrammeSettings; admins: Admin[] }) {
  const [saved, setSaved] = useState(initial)
  const [disabled, setDisabled] = useState<string[]>(initial.disabledCategories)
  const [preset, setPreset] = useState(initial.reminderPreset)
  const [thresholdText, setThresholdText] = useState(initial.allocationThresholds.join(', '))
  const [recipients, setRecipients] = useState<string[]>(initial.opsRecipientUserIds)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const thresholds = useMemo(() => parseThresholds(thresholdText), [thresholdText])
  const remindersOff = disabled.includes('reminders')
  const allAdmins = recipients.length === 0

  const current: ProgrammeSettings = {
    disabledCategories: [...disabled].sort(),
    reminderPreset: preset,
    allocationThresholds: thresholds ?? saved.allocationThresholds,
    opsRecipientUserIds: [...recipients].sort(),
  }
  const norm = (s: ProgrammeSettings) =>
    JSON.stringify({ ...s, disabledCategories: [...s.disabledCategories].sort(), opsRecipientUserIds: [...s.opsRecipientUserIds].sort() })
  const dirty = norm(current) !== norm(saved) || (thresholds === null)

  function toggleCategory(key: string) {
    setStatus(null)
    setDisabled((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]))
  }

  function toggleRecipient(userId: string) {
    setStatus(null)
    setRecipients((list) => (list.includes(userId) ? list.filter((id) => id !== userId) : [...list, userId]))
  }

  async function save() {
    if (!thresholds) {
      setStatus({ kind: 'error', text: 'Thresholds must be up to five whole numbers between 1 and 99.' })
      return
    }
    setSaving(true)
    setStatus(null)
    try {
      const res = await fetch('/api/partner/notification-settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          disabled_categories: current.disabledCategories,
          reminder_preset: current.reminderPreset,
          allocation_thresholds: thresholds,
          ops_recipient_user_ids: current.opsRecipientUserIds,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'save failed')
      setSaved({ ...current, allocationThresholds: thresholds })
      setThresholdText(thresholds.join(', '))
      setStatus({ kind: 'ok', text: 'Settings saved.' })
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Settings couldn’t be saved.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-navy">For your candidates</h2>
        <p className="mt-1 text-sm text-slate-600">
          Switching a category off stops it for everyone in your programme. Required notices, such as sign-in, security
          and payment messages, can&apos;t be switched off.
        </p>
        <ul className="mt-4 divide-y divide-slate-100">
          {SWITCHABLE.map((c) => {
            const on = !disabled.includes(c.key)
            return (
              <li key={c.key} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{c.label}</p>
                  <p className="text-[13px] text-slate-500">{c.description}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`${c.label} for your programme`}
                  onClick={() => toggleCategory(c.key)}
                  className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2',
                    on ? 'bg-navy' : 'bg-slate-300',
                  )}
                >
                  <span className={cn('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', on ? 'translate-x-5' : 'translate-x-0.5')} />
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <fieldset className="rounded-lg border border-slate-200 bg-white p-5" disabled={remindersOff}>
        <legend className="sr-only">Reminder cadence</legend>
        <h2 className="text-base font-semibold text-navy">Reminder cadence</h2>
        <p className="mt-1 text-sm text-slate-600">
          {remindersOff
            ? 'Reminders are switched off for your programme, so no cadence applies.'
            : 'How often candidates are reminded. Reminders stop as soon as the candidate acts, and are only sent during the day in their timezone.'}
        </p>
        <div className={cn('mt-4 space-y-2', remindersOff && 'opacity-50')}>
          {PRESETS.map((p) => (
            <label
              key={p.value}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-md border p-3',
                preset === p.value ? 'border-navy bg-slate-50' : 'border-slate-200',
              )}
            >
              <input
                type="radio"
                name="preset"
                value={p.value}
                checked={preset === p.value}
                onChange={() => { setStatus(null); setPreset(p.value) }}
                className="mt-1 accent-[var(--color-navy)]"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{p.label}</span>
                <span className="block text-[13px] text-slate-500">{p.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-navy">Credit alerts</h2>
        <label className="mt-3 block text-sm font-medium text-slate-700" htmlFor="thresholds">
          Alert when committed credits left fall below (%)
        </label>
        <p className="mb-1.5 text-xs text-slate-500">
          Up to five values, separated by commas. Each alert is sent once per allocation period. You are always told when
          the committed credits are used up.
        </p>
        <input
          id="thresholds"
          value={thresholdText}
          onChange={(e) => { setStatus(null); setThresholdText(e.target.value) }}
          inputMode="numeric"
          aria-invalid={thresholds === null}
          className={cn(
            'w-40 rounded-md border px-3 py-2 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal',
            thresholds === null ? 'border-red-400' : 'border-slate-300',
          )}
        />
        {thresholds === null && <p className="mt-1 text-xs text-red-600">Use whole numbers between 1 and 99, for example 20, 10.</p>}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-navy">Who gets programme alerts</h2>
        <p className="mt-1 text-sm text-slate-600">
          Programme operations alerts and the weekly summary. If you don&apos;t choose anyone, every admin gets them. Each
          admin can still switch them off for themselves.
        </p>
        <ul className="mt-4 space-y-2">
          {admins.map((a) => (
            <li key={a.userId}>
              <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-800">
                <input
                  type="checkbox"
                  checked={allAdmins || recipients.includes(a.userId)}
                  onChange={() => {
                    // From "everyone", unticking one person means everyone else.
                    if (allAdmins) {
                      setStatus(null)
                      setRecipients(admins.filter((x) => x.userId !== a.userId).map((x) => x.userId))
                    } else toggleRecipient(a.userId)
                  }}
                  className="h-4 w-4 accent-[var(--color-navy)]"
                />
                <span>
                  <span className="font-medium">{a.name ?? a.email ?? 'Admin'}</span>
                  {a.name && a.email && <span className="text-slate-500"> · {a.email}</span>}
                  {a.isYou && <span className="text-slate-500"> (you)</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!allAdmins && (
          <button
            type="button"
            onClick={() => { setStatus(null); setRecipients([]) }}
            className="mt-3 text-xs font-medium text-teal hover:underline"
          >
            Send to every admin
          </button>
        )}
      </section>

      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="rounded-md bg-navy px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {status && (
          <p role="status" className={cn('text-sm', status.kind === 'ok' ? 'text-emerald-600' : 'text-red-600')}>
            {status.text}
          </p>
        )}
      </div>
    </div>
  )
}
