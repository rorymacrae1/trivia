/**
 * Google AdSense (ADR-0039). Off unless the page carries a slot number, which `middleware.ts` adds when `ADSENSE_SLOT`
 * is set. Google's own message asks the player about cookies. No advert is requested until they have said yes, or
 * Google says the message doesn't apply where they are; without an answer, or with no message, there are none.
 */

interface TcData {
  gdprApplies?: boolean
  eventStatus?: string
  purpose?: { consents?: Record<string, boolean> }
}

declare global {
  interface Window {
    adsbygoogle?: object[]
    googlefc?: { callbackQueue?: object[]; showRevocationMessage?: () => void }
    __tcfapi?: (command: string, version: number, done: (data: TcData, ok: boolean) => void) => void
  }
}

const meta = (name: string) =>
  document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? ''

/** The advert to show, or null while adverts are switched off. */
export function adUnit(): { client: string; slot: string } | null {
  const client = meta('google-adsense-account')
  const slot = meta('tengle-ad-slot')
  return client && slot ? { client, slot } : null
}

let allowed = false
let loading = false
const listeners = new Set<() => void>()

function set(next: boolean) {
  if (next === allowed) return
  allowed = next
  for (const tell of listeners) tell()
}

/** Purpose 1 is storing cookies on the device; Google says not to ask for adverts without it. */
function heard(data: TcData, ok: boolean) {
  if (!ok) return
  if (data.gdprApplies === false) return set(true)
  if (data.eventStatus === 'tcloaded' || data.eventStatus === 'useractioncomplete')
    set(data.purpose?.consents?.['1'] === true)
}

const queue = (callback: object) => {
  window.googlefc ??= {}
  window.googlefc.callbackQueue ??= []
  window.googlefc.callbackQueue.push(callback)
}

/** Loads Google's script, once. It shows its cookie message by itself. */
function load(client: string) {
  if (loading) return
  loading = true
  queue({ CONSENT_API_READY: () => window.__tcfapi?.('addEventListener', 2, heard) })
  const script = document.createElement('script')
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`
  script.async = true
  script.crossOrigin = 'anonymous'
  // Blocked or offline: the next slot tries again.
  script.onerror = () => {
    script.remove()
    loading = false
  }
  document.head.append(script)
}

export const ads = {
  allowed: () => allowed,
  subscribe(tell: () => void) {
    listeners.add(tell)
    return () => void listeners.delete(tell)
  },
  /** Gets Google's script, and with it the cookie message. Call only where an advert is about to be shown. */
  prepare() {
    const unit = adUnit()
    if (unit) load(unit.client)
  },
  /** Fills the advert that was just added to the page. */
  fill() {
    ;(window.adsbygoogle ??= []).push({})
  },
  /** Shows the cookie message again, so the player can change their answer. */
  askAgain() {
    ads.prepare()
    queue({ CONSENT_API_READY: () => window.googlefc?.showRevocationMessage?.() })
  },
}
