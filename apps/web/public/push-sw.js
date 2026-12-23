// The Daily reminder's half of the service worker (ADR-0028). The worker itself is generated at build time
// (vite.config.ts, ADR-0013) and imports this file, so it has no install, activate or fetch handlers of its own:
// updates still wait until the player is between rounds.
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
      icon: '/icons/icon-192.png',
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
