// Top 10 Trivia service worker (ADR-0028). It only shows the Daily reminder: no caching, no offline, no fetch
// handler, so the site loads exactly as before.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = { title: 'Your Daily is ready', body: '', url: '/daily' }
  try {
    data = { ...data, ...event.data.json() }
  } catch {
    // A push without a body still says the Daily is ready.
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/apple-touch-icon.png',
      tag: 'daily-reminder',
      data: { url: data.url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url ?? '/daily', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      const open = tabs.find((t) => t.url.startsWith(self.location.origin))
      if (open) return open.navigate(url).then((t) => t?.focus())
      return self.clients.openWindow(url)
    }),
  )
})
