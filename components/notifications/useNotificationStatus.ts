'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'

// Shared unread count and bouncing-email flag for the bell and the banner
// (Spec 23 section 10.2). One Supabase Realtime subscription per tab on the
// user's own notifications rows (RLS applies to Realtime too); if the socket
// isn't connected, the count is polled every 60 seconds instead (AC10).

type Status = {
  unread: number
  emailBouncing: boolean
  loaded: boolean
  /** Bumped on every Realtime change so open lists can refetch. */
  version: number
  refresh: () => Promise<void>
}

function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

export const useNotificationStore = create<Status>((set, get) => ({
  unread: 0,
  emailBouncing: false,
  loaded: false,
  version: 0,
  refresh: async () => {
    try {
      // First call of a page load also reports the browser's timezone, so
      // quiet hours and 08:00 digests use local time (Spec 23 Slice 3). The
      // server keeps it only if the person hasn't got one yet.
      let url = '/api/notifications/unread-count'
      if (!get().loaded) {
        const tz = browserTimeZone()
        if (tz) url += `?tz=${encodeURIComponent(tz)}`
      }
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) return
      const body = (await res.json()) as { unread: number; emailBouncing: boolean }
      set({ unread: body.unread, emailBouncing: body.emailBouncing, loaded: true })
    } catch {
      // Offline or signed out: keep the last known values.
    }
  },
}))

const POLL_MS = 60_000
let subscribers = 0
let teardown: (() => void) | null = null

function start() {
  const supabase = createClient()
  const { refresh } = useNotificationStore.getState()
  let channel: RealtimeChannel | null = null
  let poll: ReturnType<typeof setInterval> | null = null
  let stopped = false

  const startPolling = () => {
    if (!poll) poll = setInterval(() => void useNotificationStore.getState().refresh(), POLL_MS)
  }
  const stopPolling = () => {
    if (poll) clearInterval(poll)
    poll = null
  }

  void refresh()
  startPolling() // until Realtime confirms it is connected

  supabase.auth.getUser().then(({ data }) => {
    const uid = data.user?.id
    if (!uid || stopped) return
    channel = supabase
      .channel(`notifications:${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `recipient_user_id=eq.${uid}` },
        () => {
          useNotificationStore.setState((s) => ({ version: s.version + 1 }))
          void useNotificationStore.getState().refresh()
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') stopPolling()
        else startPolling() // CHANNEL_ERROR, TIMED_OUT, CLOSED
      })
  })

  const onFocus = () => void useNotificationStore.getState().refresh()
  window.addEventListener('focus', onFocus)

  return () => {
    stopped = true
    stopPolling()
    window.removeEventListener('focus', onFocus)
    if (channel) void supabase.removeChannel(channel)
  }
}

/** Mount wherever the count is shown; the subscription is shared. */
export function useNotificationStatus() {
  useEffect(() => {
    subscribers += 1
    if (subscribers === 1) teardown = start()
    return () => {
      subscribers -= 1
      if (subscribers === 0 && teardown) {
        teardown()
        teardown = null
      }
    }
  }, [])
  return useNotificationStore()
}
