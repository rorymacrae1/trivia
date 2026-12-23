/**
 * The service worker (ADR-0013 §1): built by vite-plugin-pwa (vite.config.ts), registered here. A new version is
 * downloaded in the background and then waits. The player is offered it between rounds (UpdateNotice), so nothing
 * changes under a running round.
 */
const CHECK_EVERY_MS = 60 * 60 * 1000

let waiting: ServiceWorker | null = null
const listeners = new Set<() => void>()

function setWaiting(worker: ServiceWorker | null) {
  waiting = worker
  listeners.forEach((l) => l())
}

export function subscribeUpdate(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const isUpdateReady = () => waiting !== null

/** Pages come from the network first, so a page can already be the version the new worker was built with. */
export function isCurrent(freshHtml: string, doc: Document = document): boolean {
  const files = freshHtml.match(/\/assets\/[\w.-]+/g) ?? []
  return files.length > 0 && files.every((f) => doc.querySelector(`[src="${f}"], [href="${f}"]`))
}

async function pageIsCurrent(): Promise<boolean> {
  try {
    // The query keeps the old worker from answering with its own copy.
    const res = await fetch('/index.html?fresh', { cache: 'no-store' })
    return res.ok && isCurrent(await res.text())
  } catch {
    return false
  }
}

const activate = (worker: ServiceWorker) => worker.postMessage({ type: 'SKIP_WAITING' })

async function offer(worker: ServiceWorker) {
  if (await pageIsCurrent()) activate(worker)
  else setWaiting(worker)
}

async function start() {
  // Undefined where a test or a browser extension blocks workers; a rejection (private mode) is the same to us.
  const registration = (await navigator.serviceWorker
    .register('/sw.js', { updateViaCache: 'none' })
    .catch(() => undefined)) as ServiceWorkerRegistration | undefined
  if (!registration) return

  const watch = (worker: ServiceWorker | null) =>
    worker?.addEventListener('statechange', () => {
      // Without a controller this is the first install, not an update.
      if (worker.state === 'installed' && navigator.serviceWorker.controller) void offer(worker)
    })
  if (registration.waiting && navigator.serviceWorker.controller) void offer(registration.waiting)
  watch(registration.installing)
  registration.addEventListener('updatefound', () => watch(registration.installing))

  // An installed app is resumed for days without loading a page, which is when browsers would look for updates.
  let checkedAt = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_EVERY_MS) return
    checkedAt = Date.now()
    registration.update().catch(() => {})
  })
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  // After the page has loaded, so saving the app's files never competes with showing it.
  window.addEventListener('load', () => void start())
}

/** Switches to the new version. Only this tab reloads: another may be in the middle of a round. */
export function applyUpdate(): void {
  if (!waiting) return
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
    once: true,
  })
  // Another tab may have switched already; then there is no change left to wait for.
  if (waiting.state === 'installed') activate(waiting)
  else window.location.reload()
}
