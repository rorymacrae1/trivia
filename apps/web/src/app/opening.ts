import { z } from 'zod'
import { OPENINGS, type OpeningName } from '../components/Opening'
import { prefersInstantReveal } from '../lib/motion'
import { readKey, writeKey } from '../storage'

const OPENED = 't10:opened'
/**
 * The animation played last. Any text, so a name since removed only starts the turn over. Kept here because
 * storage/schemas is loaded later than the first screen, and this is needed before it.
 */
const lastSchema = z.string().nullable()

/** True the first time in this tab or app launch. A reload, or coming back from signing in, is not an opening. */
function isFirstLoad(): boolean {
  try {
    if (sessionStorage.getItem(OPENED)) return false
    sessionStorage.setItem(OPENED, '1')
    return true
  } catch {
    // Storage is blocked, so there is no telling: better no animation than one on every load.
    return false
  }
}

/** The animation to open with, each in turn, or null for none. */
export function chooseOpening(path: string = window.location.pathname): OpeningName | null {
  if (!isFirstLoad() || prefersInstantReveal()) return null
  // Straight into a round: its clock may be running.
  if (/^\/play\/[^/]+\/?$/.test(path)) return null
  const last = readKey('opening', lastSchema, null)
  const next = OPENINGS[(OPENINGS.findIndex((o) => o === last) + 1) % OPENINGS.length] ?? null
  writeKey('opening', next)
  return next
}
