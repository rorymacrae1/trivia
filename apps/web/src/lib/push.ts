/** Browser web push for the Daily reminder (ADR-0028). The service worker is built by vite.config.ts and imports `public/push-sw.js`. */

export type PushSupport = 'supported' | 'install-first' | 'unsupported'

/** iPhone and iPad only allow web push from the Home Screen app, so there the answer is "install first". */
export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported'
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)
    return 'supported'
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  return ios ? 'install-first' : 'unsupported'
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replaceAll('-', '+').replaceAll('_', '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** The browser's current subscription, or null. Never asks for permission. */
export async function currentPush(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  return (await reg?.pushManager.getSubscription()) ?? null
}

/** Asks for permission and subscribes. `denied` when the player (or their settings) said no. */
export async function subscribePush(
  publicKey: string,
): Promise<{ ok: true; subscription: PushSubscriptionJSON } | { ok: false; reason: 'denied' }> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return { ok: false, reason: 'denied' }
  // lib/appUpdate registers this on load; the same options here, so asking again changes nothing.
  const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
  await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }))
  return { ok: true, subscription: sub.toJSON() }
}

/** Unsubscribes this browser. Returns the endpoint it had, so the server can forget it. */
export async function unsubscribePush(): Promise<string | null> {
  const sub = await currentPush()
  if (!sub) return null
  const { endpoint } = sub
  await sub.unsubscribe()
  return endpoint
}
