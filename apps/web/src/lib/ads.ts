import { z } from 'zod'
import { readKey, writeKey } from '../storage'

/**
 * Google AdSense (ADR-0039). Off unless the page carries a slot number, which `middleware.ts` adds when `ADSENSE_SLOT`
 * is set. Children are likely to play and we don't know anyone's age, so every player gets the settings for a child:
 * nothing from Google loads until the player says yes, and every advert is asked for as one for a child.
 */

declare global {
  interface Window {
    adsbygoogle?: object[] & { requestNonPersonalizedAds?: 0 | 1 }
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

/** What the player said, kept in this browser. Null until they have chosen. */
type Choice = 'yes' | 'no' | null
const KEY = 'ads'
const read = (): Choice => readKey(KEY, z.enum(['yes', 'no']).nullable(), null)

const listeners = new Set<() => void>()

/** Google's cookies on this site's own address. The browser gives us no way to remove those on Google's. */
function forgetCookies() {
  for (const name of ['__gads', '__gpi', '__eoi'])
    for (const domain of ['', `; domain=.${window.location.hostname}`])
      document.cookie = `${name}=; max-age=0; path=/${domain}`
}

export const adChoice = {
  get: read,
  set(next: 'yes' | 'no') {
    writeKey(KEY, next)
    if (next === 'no') forgetCookies()
    for (const tell of listeners) tell()
  },
  subscribe(tell: () => void) {
    listeners.add(tell)
    return () => void listeners.delete(tell)
  },
}

let loading = false

/** Loads Google's script, once. */
function load(client: string) {
  if (loading) return
  loading = true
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

/** Fills the advert that was just added to the page. Only for a player who said yes. */
export function fillAd(client: string) {
  const queue = (window.adsbygoogle ??= [])
  queue.requestNonPersonalizedAds = 1
  queue.push({})
  load(client)
}
