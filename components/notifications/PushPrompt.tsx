'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { BellRing, X } from 'lucide-react'
import { loadPushConfig, permission, pushHeartbeat, pushSupport, turnOnPush, type PushSupport } from '@/lib/notifications/pushClient'
import { IosInstallSteps } from './IosInstallSteps'

// Spec 23 section 12.2: the soft prompt. Ours first; the browser's own
// permission dialog only follows if the person says yes. Staff consoles only:
// candidates' age isn't known, so they get no prompt and turn push on in
// their notification settings instead (13.4). "Not now" hides it for 30
// days. Every console mounts this; with allowPrompt false it only sends the
// daily heartbeat that keeps this device from being pruned (12.5).

const DISMISS_KEY = 'cb_push_prompt_dismissed'
const SNOOZE_MS = 30 * 86_400_000

export function PushPrompt({ allowPrompt }: { allowPrompt: boolean }) {
  const [state, setState] = useState<{ support: PushSupport; publicKey: string } | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void pushHeartbeat()
    if (!allowPrompt) return
    let cancelled = false
    ;(async () => {
      const snoozed = Number(localStorage.getItem(DISMISS_KEY) ?? 0)
      if (Date.now() - snoozed < SNOOZE_MS) return
      const support = pushSupport()
      if (support === 'unsupported' || support === 'ios_too_old') return
      if (support === 'supported' && permission() !== 'default') return // already granted or blocked
      const cfg = await loadPushConfig()
      if (cancelled || !cfg?.configured || !cfg.publicKey) return
      setState({ support, publicKey: cfg.publicKey })
    })()
    return () => {
      cancelled = true
    }
  }, [allowPrompt])

  if (!state) return null

  function snooze() {
    localStorage.setItem(DISMISS_KEY, String(Date.now()))
    setState(null)
  }

  async function yes() {
    setBusy(true)
    const res = await turnOnPush({ publicKey: state!.publicKey, enableDefaults: true })
    setBusy(false)
    if (res.ok) setDone('Push is on for this device. Change what you get in your notification settings.')
    else if (res.reason === 'denied') snooze()
    else setDone('Push couldn’t be turned on in this browser. You can try again from your notification settings.')
  }

  return (
    <div role="region" aria-label="Push notifications" className="border-b border-sky-200 bg-sky-50 text-navy">
      <div className="mx-auto flex max-w-6xl items-start gap-3 px-6 py-3 text-sm">
        <BellRing size={18} aria-hidden="true" className="mt-0.5 flex-shrink-0" />
        <div className="min-w-0 flex-1">
          {done ? (
            <p>
              {done}{' '}
              <Link href="/account/notifications" className="font-semibold underline underline-offset-2">Notification settings</Link>
            </p>
          ) : state.support === 'ios_needs_install' ? (
            <>
              <p className="font-semibold">Get notified when work is waiting for you</p>
              <div className="mt-1"><IosInstallSteps /></div>
            </>
          ) : (
            <>
              <p className="font-semibold">Get notified on this device when work is waiting for you?</p>
              <p className="mt-0.5">Short alerts like “A submission is ready for your review”. No names or results on your lock screen.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={yes} className="min-h-9 rounded-lg bg-navy px-4 font-semibold text-white hover:opacity-90 disabled:opacity-50">
                  {busy ? 'Turning on…' : 'Turn on'}
                </button>
                <button type="button" onClick={snooze} className="min-h-9 rounded-lg border border-slate-300 bg-white px-4 font-medium text-navy hover:bg-slate-50">
                  Not now
                </button>
              </div>
            </>
          )}
        </div>
        <button type="button" onClick={done ? () => setState(null) : snooze} aria-label="Close" className="flex-shrink-0 rounded p-1 hover:bg-black/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
