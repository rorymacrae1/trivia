import { prefersInstantReveal } from '../lib/motion'

const OPENED = 't10:opened'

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

/** Whether this page load opens with the animation. Call it once: the first call uses the opening up. */
export function takeOpening(path: string = window.location.pathname): boolean {
  if (!isFirstLoad() || prefersInstantReveal()) return false
  // Straight into a round: its clock may be running.
  return !/^\/play\/[^/]+\/?$/.test(path)
}
