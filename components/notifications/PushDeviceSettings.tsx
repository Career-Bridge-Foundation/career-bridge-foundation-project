'use client'

import { useCallback, useEffect, useState } from 'react'
import { BellRing, Smartphone } from 'lucide-react'
import {
  currentSubscription, endpointTail, loadPushConfig, permission, pushSupport, turnOffPush, turnOnPush,
  type PushConfig, type PushSupport,
} from '@/lib/notifications/pushClient'
import { IosInstallSteps } from './IosInstallSteps'

// Spec 23 Slice 5: "Push on this device" in the preference centre. Turning
// it on subscribes this browser; which notifications come by push is chosen
// in the table below (all off until switched on, section 13.4). Also lists
// the person's other devices so they can remove ones they no longer use.

type Snapshot = { config: PushConfig | null; support: PushSupport; perm: NotificationPermission | 'unsupported'; tail: string | null }

async function snapshot(): Promise<Snapshot> {
  const [config, sub] = await Promise.all([loadPushConfig(), currentSubscription().catch(() => null)])
  return { config, support: pushSupport(), perm: permission(), tail: endpointTail(sub) }
}

export function PushDeviceSettings({ isStaff, onChanged }: { isStaff: boolean; onChanged: () => void }) {
  const [config, setConfig] = useState<PushConfig | null>(null)
  const [support, setSupport] = useState<PushSupport | null>(null)
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('default')
  const [thisTail, setThisTail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const apply = useCallback((v: Snapshot) => {
    setConfig(v.config)
    setSupport(v.support)
    setPerm(v.perm)
    setThisTail(v.tail)
  }, [])
  const refresh = useCallback(async () => apply(await snapshot()), [apply])

  useEffect(() => {
    let cancelled = false
    snapshot().then((v) => !cancelled && apply(v))
    return () => {
      cancelled = true
    }
  }, [apply])

  if (!config?.configured || !support) return null
  const onHere = !!thisTail && config.devices.some((d) => d.endpointTail === thisTail)
  const others = config.devices.filter((d) => d.endpointTail !== thisTail)

  async function turnOn() {
    setBusy(true)
    setMessage(null)
    const res = await turnOnPush({ publicKey: config!.publicKey!, enableDefaults: isStaff })
    setBusy(false)
    if (!res.ok) {
      setMessage(res.reason === 'denied'
        ? 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.'
        : 'Push couldn’t be turned on in this browser. Try again, or use another browser.')
    } else {
      setMessage(isStaff
        ? 'Push is on for this device. The notifications that suit your role are switched on below; change them any time.'
        : 'Push is on for this device. Now choose below which notifications you want by push, then save.')
      onChanged()
    }
    await refresh()
  }

  async function turnOff() {
    setBusy(true)
    await turnOffPush('unsubscribed')
    setBusy(false)
    setMessage('Push is off for this device.')
    await refresh()
  }

  async function remove(id: string) {
    setBusy(true)
    await fetch('/api/notifications/push', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null)
    setBusy(false)
    await refresh()
  }

  const fmt = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))

  return (
    <section aria-labelledby="push-device" className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 id="push-device" className="flex items-center gap-2 text-base font-semibold text-slate-900">
        <BellRing size={18} aria-hidden="true" className="text-teal" />
        Push notifications on this device
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-500">
        Short alerts like “Your results are ready”. Lock screens never show results, scores or names: you see the detail after you open it.
      </p>

      <div className="mt-4">
        {support === 'unsupported' && <p className="text-sm text-slate-600">This browser doesn’t support push notifications.</p>}
        {support === 'ios_too_old' && <p className="text-sm text-slate-600">Push needs iOS 16.4 or later. Update your iPhone or iPad to use it.</p>}
        {support === 'ios_needs_install' && <IosInstallSteps />}
        {support === 'supported' && perm === 'denied' && (
          <p className="text-sm text-slate-600">Notifications are blocked for this site. Allow them in your browser’s site settings, then reload this page.</p>
        )}
        {support === 'supported' && perm !== 'denied' && (
          onHere ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-slate-800">Push is on for this device.</span>
              <button type="button" disabled={busy} onClick={turnOff} className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-navy hover:bg-slate-50 disabled:opacity-50">
                Turn off on this device
              </button>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={turnOn} className="min-h-10 rounded-lg bg-navy px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
              {busy ? 'Turning on…' : 'Turn on push on this device'}
            </button>
          )
        )}
        {message && <p role="status" className="mt-3 text-sm text-slate-700">{message}</p>}
      </div>

      {others.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <h3 className="text-sm font-semibold text-slate-800">Your other devices</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {others.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
                <Smartphone size={16} aria-hidden="true" className="text-slate-400" />
                <span className="flex-1">{d.label} <span className="text-slate-400">· added {fmt(d.createdAt)}</span></span>
                <button type="button" disabled={busy} onClick={() => remove(d.id)} className="text-sm font-medium text-red-700 underline underline-offset-2 disabled:opacity-50">
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
