/* Spec 23 Slice 5: web push service worker.
 *
 * Shows the notification the server sent (title, generic body, app path)
 * and opens that path on tap. Nothing else: no caching, no offline pages,
 * so it can't serve a stale app. The text is generic by rule (section 12.4);
 * the detail loads after the tap, behind sign-in.
 */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

function safePath(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : '/'
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 120) : 'You have a new notification'
  const options = {
    body: typeof data.body === 'string' ? data.body.slice(0, 200) : undefined,
    icon: '/favicon.png',
    badge: '/favicon.png',
    tag: typeof data.tag === 'string' ? data.tag.slice(0, 200) : undefined,
    data: { url: safePath(data.url) },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        await client.focus()
        if ('navigate' in client) return client.navigate(target)
        return
      }
    }
    return self.clients.openWindow(target)
  })())
})

// The browser replaced the subscription (keys rotated, or it expired):
// register the new one for whoever is signed in on this site.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const res = await fetch('/api/notifications/push', { credentials: 'same-origin' })
      if (!res.ok) return
      const { publicKey } = await res.json()
      if (!publicKey) return
      const raw = atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (publicKey.length % 4)) % 4))
      const key = Uint8Array.from(raw, (c) => c.charCodeAt(0))
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      await fetch('/api/notifications/push', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON(), replaces: event.oldSubscription ? event.oldSubscription.endpoint : null }),
      })
    } catch (e) {
      // Best effort: the next page load re-registers it.
    }
  })())
})
