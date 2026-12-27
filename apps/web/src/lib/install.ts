/**
 * Installing the web app (ADR-0013 §1). Chromium hands the page an event it can use later to open its own install
 * prompt; Safari on iPhone and iPad has none, so the player is shown the steps instead.
 */
interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallRoute = 'prompt' | 'ios' | null

let saved: InstallPromptEvent | null = null
const listeners = new Set<() => void>()

function save(event: InstallPromptEvent | null) {
  saved = event
  listeners.forEach((l) => l())
}

/** Running as an installed app, not in a browser tab. */
export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    ('standalone' in navigator && navigator.standalone === true)
  )
}

/** iPadOS calls itself a Mac; no Mac has a touch screen. */
export function isIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  )
}

/** Call once, before the first render: the browser sends its event early and only once. */
export function watchInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    save(event as InstallPromptEvent)
  })
  window.addEventListener('appinstalled', () => save(null))
  // Asks the browser not to clear local progress when space runs low. Best effort, so the answer isn't used.
  if (isStandalone()) void navigator.storage?.persist?.().catch(() => {})
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** How this player can install the app; null when they can't, or already have. */
export function installRoute(): InstallRoute {
  if (isStandalone()) return null
  if (saved) return 'prompt'
  return isIos() ? 'ios' : null
}

/** Opens the browser's install prompt. The event works once, so the route is gone afterwards. */
export async function promptInstall(): Promise<boolean> {
  const event = saved
  if (!event) return false
  const { outcome } = await event.prompt()
  save(null)
  return outcome === 'accepted'
}
