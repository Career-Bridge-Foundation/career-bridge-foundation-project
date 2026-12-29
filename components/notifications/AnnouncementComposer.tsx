'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { formatWindow } from '@/lib/notifications/announcementFormat'

// Spec 23 sections 11 and 16.4: write, schedule, end and withdraw
// announcements, with the audience count shown before publishing.
// Times are entered in the author's own timezone and stored as UTC.
// scope 'admin': /admin/notifications/announcements, everything.
// scope 'partner' (Slice 4b): /partner/notifications/announcements, their
// own candidates and mentors, general info or warning, no email. The API
// enforces the same limits (narrowPartnerDraft).

type Severity = 'info' | 'warning' | 'critical'
type Kind = 'general' | 'maintenance' | 'legal'
type Row = {
  id: string
  partner_id: string | null
  audience: { roles?: string[]; partner_ids?: string[]; disciplines?: string[] }
  severity: Severity
  kind: Kind
  title: string
  body: string
  cta_label: string | null
  cta_url: string | null
  starts_at: string
  ends_at: string | null
  window_starts_at: string | null
  window_ends_at: string | null
  dismissible: boolean
  send_email: boolean
  status: 'draft' | 'scheduled' | 'live' | 'ended' | 'withdrawn'
  published_at: string | null
  author_user_id: string | null
  withdrawn_by: string | null
}

const ROLES: { key: string; label: string }[] = [
  { key: 'candidate', label: 'Candidates' },
  { key: 'mentor', label: 'Mentors' },
  { key: 'partner', label: 'Partner admins' },
  { key: 'reviewer', label: 'Reviewers' },
  { key: 'content_developer', label: 'Content developers' },
  { key: 'admin', label: 'Admins' },
  { key: 'super_admin', label: 'Super admins' },
]

const STATUS_STYLE: Record<Row['status'], string> = {
  draft: 'bg-slate-100 text-slate-700',
  scheduled: 'bg-sky-100 text-sky-800',
  live: 'bg-emerald-100 text-emerald-800',
  ended: 'bg-slate-100 text-slate-500',
  withdrawn: 'bg-red-50 text-red-700',
}

type Form = {
  title: string
  body: string
  ctaLabel: string
  ctaUrl: string
  severity: Severity
  kind: Kind
  roles: string[]
  partnerIds: string[]
  disciplines: string[]
  startsAt: string
  endsAt: string
  windowStartsAt: string
  windowEndsAt: string
  dismissible: boolean
  sendEmail: boolean
}

const EMPTY: Form = {
  title: '', body: '', ctaLabel: '', ctaUrl: '', severity: 'info', kind: 'general',
  roles: [], partnerIds: [], disciplines: [], startsAt: '', endsAt: '', windowStartsAt: '', windowEndsAt: '',
  dismissible: true, sendEmail: false,
}

/** ISO → value for <input type="datetime-local"> in the browser's timezone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null)

const fmt = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : ''

const inputCls = 'min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal'
const labelCls = 'flex flex-col gap-1 text-xs font-medium text-slate-600'

type Props = {
  scope: 'admin' | 'partner'
  partners?: { id: string; name: string; status: string }[]
  disciplines: { slug: string; name: string }[]
}

export function AnnouncementComposer({ scope, partners = [], disciplines }: Props) {
  const isPartner = scope === 'partner'
  const api = isPartner ? '/api/partner/announcements' : '/api/admin/announcements'
  const roleChoices = isPartner ? ROLES.filter((r) => r.key === 'candidate' || r.key === 'mentor') : ROLES
  const [items, setItems] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [confirmWithdraw, setConfirmWithdraw] = useState<string | null>(null)
  const [count, setCount] = useState<{ total: number; byRole: Record<string, number> } | null>(null)
  const [counting, setCounting] = useState(false)
  const [reloads, setReloads] = useState(0)
  // "Now" for the schedule-or-publish label, kept current every 30 seconds.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [])

  const tzName = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])
  const partnerName = useMemo(() => new Map(partners.map((p) => [p.id, p.name])), [partners])
  const discName = useMemo(() => new Map(disciplines.map((d) => [d.slug, d.name])), [disciplines])

  useEffect(() => {
    let cancelled = false
    fetch(api, { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error ?? 'could not load announcements')
        if (!cancelled) {
          setItems(body.items as Row[])
          setError(null)
        }
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [reloads, api])

  const audience = useMemo(() => ({
    ...(form.roles.length ? { roles: form.roles } : {}),
    ...(form.partnerIds.length ? { partner_ids: form.partnerIds } : {}),
    ...(form.disciplines.length ? { disciplines: form.disciplines } : {}),
  }), [form.roles, form.partnerIds, form.disciplines])

  // Audience preview (16.4), debounced.
  useEffect(() => {
    let cancelled = false
    const t = window.setTimeout(async () => {
      setCounting(true)
      const res = await fetch(`${api}?preview=${encodeURIComponent(JSON.stringify(audience))}`, { cache: 'no-store' }).catch(() => null)
      const body = res ? await res.json().catch(() => null) : null
      if (!cancelled) {
        setCount(res?.ok && body ? body : null)
        setCounting(false)
      }
    }, 500)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [audience, api])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setConfirmPublish(false)
    setForm((f) => ({ ...f, [k]: v }))
  }
  const toggle = (k: 'roles' | 'partnerIds' | 'disciplines', v: string) =>
    set(k, form[k].includes(v) ? form[k].filter((x) => x !== v) : [...form[k], v])

  const isMaintenance = form.kind === 'maintenance'
  const effectiveSeverity: Severity = isMaintenance ? 'critical' : form.severity
  const canEmail = effectiveSeverity === 'critical' || form.kind === 'legal'
  const startsLater = !!form.startsAt && new Date(form.startsAt).getTime() > now

  const payload = () => ({
    title: form.title,
    body: form.body,
    ctaLabel: form.ctaLabel || null,
    ctaUrl: form.ctaUrl || null,
    severity: effectiveSeverity,
    kind: form.kind,
    audience,
    startsAt: fromLocalInput(form.startsAt),
    endsAt: fromLocalInput(form.endsAt),
    windowStartsAt: isMaintenance ? fromLocalInput(form.windowStartsAt) : null,
    windowEndsAt: isMaintenance ? fromLocalInput(form.windowEndsAt) : null,
    dismissible: effectiveSeverity === 'critical' ? false : form.dismissible,
    sendEmail: canEmail && form.sendEmail,
  })

  async function call(method: 'POST' | 'PATCH', body: Record<string, unknown>): Promise<boolean> {
    setSaving(true)
    setError(null)
    const res = await fetch(api, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const out = res ? await res.json().catch(() => ({})) : {}
    setSaving(false)
    if (!res?.ok) {
      setError(out.error ?? 'something went wrong')
      return false
    }
    setReloads((n) => n + 1)
    return true
  }

  async function save(publish: boolean) {
    let ok: boolean
    if (editingId) {
      ok = await call('PATCH', { id: editingId, action: 'update', ...payload() })
      if (ok && publish) ok = await call('PATCH', { id: editingId, action: 'publish' })
    } else {
      ok = await call('POST', { ...payload(), publish })
    }
    if (ok) {
      setForm(EMPTY)
      setEditingId(null)
      setConfirmPublish(false)
    }
  }

  function edit(r: Row) {
    setEditingId(r.id)
    setConfirmPublish(false)
    setForm({
      title: r.title, body: r.body, ctaLabel: r.cta_label ?? '', ctaUrl: r.cta_url ?? '',
      severity: r.severity, kind: r.kind,
      roles: r.audience?.roles ?? [], partnerIds: r.audience?.partner_ids ?? [], disciplines: r.audience?.disciplines ?? [],
      startsAt: toLocalInput(r.starts_at), endsAt: toLocalInput(r.ends_at),
      windowStartsAt: toLocalInput(r.window_starts_at), windowEndsAt: toLocalInput(r.window_ends_at),
      dismissible: r.dismissible, sendEmail: r.send_email,
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const audienceSummary = useCallback((r: Row) => {
    const parts: string[] = []
    if (r.partner_id && !isPartner) parts.push(`Written by ${partnerName.get(r.partner_id) ?? 'a partner'}`)
    parts.push(r.audience?.roles?.length ? r.audience.roles.map((k) => ROLES.find((x) => x.key === k)?.label ?? k).join(', ') : 'Everyone')
    if (r.audience?.partner_ids?.length) parts.push(r.audience.partner_ids.map((id) => partnerName.get(id) ?? 'unknown partner').join(', '))
    if (r.audience?.disciplines?.length) parts.push(r.audience.disciplines.map((d) => discName.get(d) ?? d).join(', '))
    return parts.join(' · ')
  }, [partnerName, discName, isPartner])

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">{isPartner ? 'Programme announcements' : 'Announcements'}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isPartner
              ? 'A banner for your candidates and mentors during its window, plus an item in their inbox. Shown in the app only. You can have up to 3 scheduled or live at once. Evidentize admins can see every announcement and remove any that break the platform rules.'
              : 'A banner at the top of each console during its window, plus an inbox item. Email only for critical or legal announcements. Candidates never get product news by email.'}
          </p>
        </div>
        <Link href={isPartner ? '/partner/notifications' : '/admin/notifications'} className="text-sm font-medium text-navy underline underline-offset-2">Notifications</Link>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <form
        className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5"
        onSubmit={(e) => {
          e.preventDefault()
          setConfirmPublish(true)
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-navy">{editingId ? 'Edit announcement' : 'New announcement'}</h2>
          {editingId && (
            <button type="button" onClick={() => { setEditingId(null); setForm(EMPTY) }} className="text-sm text-slate-600 underline underline-offset-2">
              Cancel editing
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {!isPartner && <label className={labelCls}>
            Type
            <select value={form.kind} onChange={(e) => set('kind', e.target.value as Kind)} className={inputCls}>
              <option value="general">General</option>
              <option value="maintenance">Planned maintenance</option>
              <option value="legal">Legal or terms</option>
            </select>
          </label>}
          <label className={labelCls}>
            Severity
            <select value={effectiveSeverity} disabled={isMaintenance} onChange={(e) => set('severity', e.target.value as Severity)} className={inputCls}>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              {!isPartner && <option value="critical">Critical (can&apos;t be dismissed)</option>}
            </select>
            {isMaintenance && <span className="font-normal text-slate-500">Maintenance is always critical.</span>}
          </label>
        </div>

        <label className={labelCls}>
          Title <span className="font-normal text-slate-400">{form.title.length}/120</span>
          <input value={form.title} maxLength={120} required onChange={(e) => set('title', e.target.value)} className={inputCls} />
        </label>
        <label className={labelCls}>
          Message <span className="font-normal text-slate-400">Plain text. https:// links become clickable. {form.body.length}/2000</span>
          <textarea value={form.body} maxLength={2000} required rows={4} onChange={(e) => set('body', e.target.value)} className={`${inputCls} py-2`} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelCls}>
            Button label (optional)
            <input value={form.ctaLabel} maxLength={40} onChange={(e) => set('ctaLabel', e.target.value)} className={inputCls} />
          </label>
          <label className={labelCls}>
            Button link
            <input value={form.ctaUrl} placeholder="/simulations or https://..." onChange={(e) => set('ctaUrl', e.target.value)} className={inputCls} />
          </label>
        </div>

        {isMaintenance && (
          <fieldset className="grid gap-4 rounded-lg border border-slate-200 p-4 sm:grid-cols-2">
            <legend className="px-1 text-xs font-semibold text-slate-600">Downtime ({tzName})</legend>
            <label className={labelCls}>
              Starts
              <input type="datetime-local" required value={form.windowStartsAt} onChange={(e) => set('windowStartsAt', e.target.value)} className={inputCls} />
            </label>
            <label className={labelCls}>
              Ends
              <input type="datetime-local" required value={form.windowEndsAt} onChange={(e) => set('windowEndsAt', e.target.value)} className={inputCls} />
            </label>
            <p className="text-xs text-slate-500 sm:col-span-2">
              The banner must start at least 24 hours before the downtime. Each person sees the times in their own timezone.
              {form.windowStartsAt && ` Preview: ${formatWindow(new Date(form.windowStartsAt).toISOString(), form.windowEndsAt ? new Date(form.windowEndsAt).toISOString() : null)}.`}
            </p>
          </fieldset>
        )}

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-1 text-xs font-semibold text-slate-600">Banner shows ({tzName})</legend>
          <label className={labelCls}>
            From <span className="font-normal text-slate-400">Leave empty for now</span>
            <input type="datetime-local" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} className={inputCls} />
          </label>
          <label className={labelCls}>
            Until <span className="font-normal text-slate-400">{effectiveSeverity === 'critical' ? (isMaintenance ? 'Defaults to the end of the downtime' : 'Required for critical') : 'Optional'}</span>
            <input type="datetime-local" value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)} className={inputCls} />
          </label>
        </fieldset>

        <fieldset className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-xs font-semibold text-slate-600">
            {isPartner ? 'Audience (nothing ticked means all your candidates and mentors)' : 'Audience (nothing ticked in a group means everyone)'}
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {roleChoices.map((r) => (
              <label key={r.key} className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4" checked={form.roles.includes(r.key)} onChange={() => toggle('roles', r.key)} />
                {r.label}
              </label>
            ))}
          </div>
          {!isPartner && <details>
            <summary className="cursor-pointer text-sm font-medium text-navy">Partners {form.partnerIds.length ? `(${form.partnerIds.length})` : '(all)'}</summary>
            <div className="mt-2 flex max-h-48 flex-wrap gap-x-4 gap-y-2 overflow-y-auto">
              {partners.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="h-4 w-4" checked={form.partnerIds.includes(p.id)} onChange={() => toggle('partnerIds', p.id)} />
                  {p.name}{p.status !== 'approved' && <span className="text-xs text-slate-400">({p.status})</span>}
                </label>
              ))}
            </div>
          </details>}
          {disciplines.length > 0 && <details>
            <summary className="cursor-pointer text-sm font-medium text-navy">Disciplines {form.disciplines.length ? `(${form.disciplines.length})` : '(all)'}</summary>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
              {disciplines.map((d) => (
                <label key={d.slug} className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="h-4 w-4" checked={form.disciplines.includes(d.slug)} onChange={() => toggle('disciplines', d.slug)} />
                  {d.name}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isPartner ? 'Only people with one of these disciplines see it.' : 'Only candidates, mentors and reviewers have disciplines, so this leaves out everyone else.'}
            </p>
          </details>}
          <p aria-live="polite" className="text-sm text-slate-700">
            {counting ? 'Counting…' : count ? (
              <>
                Reaches <strong>{count.total}</strong> {count.total === 1 ? 'person' : 'people'}
                {count.total > 0 && ` (${Object.entries(count.byRole).map(([k, n]) => `${n} ${ROLES.find((r) => r.key === k)?.label.toLowerCase() ?? k}`).join(', ')})`}.
              </>
            ) : 'Couldn’t count the audience.'}
          </p>
        </fieldset>

        <div className="flex flex-col gap-2">
          <label className={`flex items-center gap-2 text-sm ${effectiveSeverity === 'critical' ? 'text-slate-400' : 'text-slate-700'}`}>
            <input type="checkbox" className="h-4 w-4" disabled={effectiveSeverity === 'critical'} checked={effectiveSeverity !== 'critical' && form.dismissible} onChange={(e) => set('dismissible', e.target.checked)} />
            People can dismiss the banner {effectiveSeverity === 'critical' && '(not for critical)'}
          </label>
          {!isPartner && <label className={`flex items-center gap-2 text-sm ${canEmail ? 'text-slate-700' : 'text-slate-400'}`}>
            <input type="checkbox" className="h-4 w-4" disabled={!canEmail} checked={canEmail && form.sendEmail} onChange={(e) => set('sendEmail', e.target.checked)} />
            Also email everyone in the audience {!canEmail && '(critical or legal only)'}
          </label>}
        </div>

        {confirmPublish ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="flex-1">
              {startsLater ? 'Schedule this' : 'Publish this now'} for {count ? `${count.total} ${count.total === 1 ? 'person' : 'people'}` : 'this audience'}
              {canEmail && form.sendEmail ? ', with an email to each of them' : ''}? Once it is live, only its end time can change.
            </span>
            <button type="button" disabled={saving} onClick={() => save(true)} className="min-h-10 rounded-lg bg-navy px-4 font-semibold text-white hover:opacity-90 disabled:opacity-50">
              {startsLater ? 'Yes, schedule' : 'Yes, publish'}
            </button>
            <button type="button" onClick={() => setConfirmPublish(false)} className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 font-medium text-slate-700">
              Back
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={saving} className="min-h-10 rounded-lg bg-navy px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
              {startsLater ? 'Schedule…' : 'Publish…'}
            </button>
            <button type="button" disabled={saving || !form.title.trim() || !form.body.trim()} onClick={() => save(false)} className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy hover:bg-slate-50 disabled:opacity-50">
              Save as draft
            </button>
          </div>
        )}
      </form>

      <section aria-labelledby="ann-list" className="flex flex-col gap-3">
        <h2 id="ann-list" className="text-base font-semibold text-navy">Recent</h2>
        {loading ? <p className="text-sm text-slate-500">Loading…</p> : items.length === 0 ? <p className="text-sm text-slate-500">No announcements yet.</p> : (
          <ul className="flex flex-col gap-3">
            {items.map((r) => (
              <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[r.status]}`}>
                        {r.status === 'withdrawn' && r.partner_id && r.withdrawn_by && r.withdrawn_by !== r.author_user_id && isPartner
                          ? 'Removed by Evidentize'
                          : r.status.charAt(0).toUpperCase() + r.status.slice(1)}
                      </span>
                      <span className="text-xs font-medium capitalize text-slate-500">{r.severity}{r.kind !== 'general' ? ` · ${r.kind}` : ''}{r.send_email ? ' · emailed' : ''}</span>
                    </div>
                    <p className="mt-1 font-semibold text-navy">{r.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{r.body}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {audienceSummary(r)} · {fmt(r.starts_at)}{r.ends_at ? ` to ${fmt(r.ends_at)}` : ', no end'}
                      {r.window_starts_at && ` · downtime ${formatWindow(r.window_starts_at, r.window_ends_at)}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-sm">
                    {(r.status === 'draft' || r.status === 'scheduled') && (
                      <button type="button" onClick={() => edit(r)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-navy hover:bg-slate-50">Edit</button>
                    )}
                    {r.status === 'live' && (
                      <button type="button" disabled={saving} onClick={() => call('PATCH', { id: r.id, action: 'end' })} className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-navy hover:bg-slate-50">End now</button>
                    )}
                    {(r.status === 'draft' || r.status === 'scheduled' || r.status === 'live') && (
                      confirmWithdraw === r.id ? (
                        <span className="flex items-center gap-2">
                          <span className="text-xs text-red-800">{r.status === 'live' ? 'Removes the banner and inbox items. Sent emails stay sent.' : 'Withdraw?'}</span>
                          <button type="button" disabled={saving} onClick={async () => { if (await call('PATCH', { id: r.id, action: 'withdraw' })) setConfirmWithdraw(null) }} className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white">
                            {r.partner_id && !isPartner ? 'Remove' : 'Withdraw'}
                          </button>
                          <button type="button" onClick={() => setConfirmWithdraw(null)} className="text-slate-600 underline">Cancel</button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setConfirmWithdraw(r.id)} className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50">
                          {r.partner_id && !isPartner ? 'Remove' : 'Withdraw'}
                        </button>
                      )
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
