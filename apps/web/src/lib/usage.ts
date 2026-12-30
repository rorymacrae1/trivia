import { z } from 'zod'
import type { UsageEvent, VisitKind } from '@t10/contracts'
import { DATA_SOURCE } from '../data/source'
import { readKey, writeKey } from '../storage'
import { isStandalone } from './install'

/**
 * Counting what gets used (ADR-0034). The server adds one to a daily total and keeps nothing about who sent it. Sent
 * without the session cookie, so it can't be tied to a player. A count that fails is lost; nothing waits for it.
 */

type Source = 'share' | 'challenge' | 'reminder' | 'app' | 'other'

const KEY = 'usage-off'

/** Players can turn counting off on the privacy page. A browser that asks sites not to track is off from the start. */
export function usageOn(): boolean {
  if ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true) return false
  return !readKey(KEY, z.boolean(), false)
}

export function setUsageOn(on: boolean): void {
  writeKey(KEY, !on)
}

let source: Source | null = null
let visit: VisitKind | null = null
let played = false
const sent = new Set<string>()

function send(event: UsageEvent): void {
  if (DATA_SOURCE !== 'api') return
  void fetch('/api/v1/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(event),
    credentials: 'omit',
    // Still sent when the tap leaves the page, as signing in does.
    keepalive: true,
  }).catch(() => {})
}

export function count(event: UsageEvent): void {
  if (usageOn()) send(event)
}

/** At most once until the page is loaded again. */
export function countOnce(event: UsageEvent): void {
  const key = `${event.event}:${event.detail}`
  if (sent.has(key)) return
  sent.add(key)
  count(event)
}

/** Sent even with counting off: the player asked us to look at this question. */
export function flagQuestion(questionId: string): void {
  send({ event: 'question_flagged', detail: questionId })
}

/** The link in a shared score. The mark only says "someone shared this", never who. Not `share`: "hare" is an answer. */
export const shareUrl = () => `${window.location.origin}/?from=score`

/**
 * How this visit started. Call before the router reads the address: the mark is taken off it, so it isn't kept in a
 * bookmark or passed on.
 */
export function readArrival(): void {
  const url = new URL(window.location.href)
  const from = url.searchParams.get('from')
  // Facebook ends the address it sends players back to with this, and the browser carries it on to our page.
  if (url.hash === '#_=_') {
    url.hash = ''
    window.history.replaceState(window.history.state, '', url)
  }
  // Coming back from Google, Facebook or Apple carries on the visit that left.
  if (url.searchParams.has('signin')) return
  source = url.pathname.startsWith('/beat/')
    ? 'challenge'
    : from === 'score'
      ? 'share'
      : from === 'reminder'
        ? from
        : isStandalone()
          ? 'app'
          : 'other'
  if (from === null) return
  url.searchParams.delete('from')
  window.history.replaceState(window.history.state, '', url)
}

/** False once the visit is counted, or when there is none to count. */
export const visitUncounted = () => source !== null && visit === null

/** Once it is known whether this browser has played before. */
export function countVisit(playedBefore: boolean): void {
  if (!source || visit) return
  visit = `${playedBefore ? 'returning' : 'new'}_${source}`
  countOnce({ event: 'visit', detail: visit })
  if (played) countPlayed()
}

/** A round started: the visit led to a game. Held until the visit itself is counted. */
export function countPlayed(): void {
  played = true
  if (visit) countOnce({ event: 'visit_played', detail: visit })
}
