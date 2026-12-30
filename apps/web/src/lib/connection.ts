/**
 * Whether the game can be reached. The browser only knows if there is a network: it says "online" on Wi-Fi that has
 * no internet, and sometimes "offline" on a computer that is connected fine. So its word starts a check, and a small
 * file of our own, which the service worker never stores, settles it.
 */

const PROBE_URL = '/manifest.webmanifest'
const PROBE_TIMEOUT_MS = 6000
/** Between checks while there is no connection; the last one repeats. */
export const RECHECK_MS = [2000, 4000, 8000, 15_000, 30_000] as const

async function probe(): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    // A hotel or café sign-in page answers everything with a redirect: that isn't the game.
    const res = await fetch(PROBE_URL, {
      method: 'HEAD',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export interface Connection {
  /** False while the game can't be reached. */
  online: () => boolean
  subscribe: (onChange: () => void) => () => void
  /** Checks now. Resolves to whether there is a connection. */
  check: () => Promise<boolean>
  /** A request got no answer. Checks, unless that is already going on. */
  suspect: () => void
}

export function createConnection(reach: () => Promise<boolean> = probe): Connection {
  const listeners = new Set<() => void>()
  let down = false
  /** The browser says there is no network, but a check got through. */
  let vouched = false
  let checking: Promise<boolean> | null = null
  /** A network event during a check makes its answer out of date. */
  let stale = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let misses = 0

  const online = () => !down && (navigator.onLine || vouched)

  /** What the listeners last heard. The browser's word can change before its event arrives. */
  let said = true

  const update = (change: () => void) => {
    change()
    if (online() === said) return
    said = online()
    for (const l of [...listeners]) l()
  }

  const schedule = () => {
    clearTimeout(timer)
    // Nobody is looking at a hidden page; it checks when it is shown again.
    if (listeners.size === 0 || document.hidden) return
    timer = setTimeout(
      () => void check(),
      RECHECK_MS[Math.min(misses, RECHECK_MS.length) - 1] ?? RECHECK_MS[0],
    )
  }

  const run = async (): Promise<boolean> => {
    let reached: boolean
    do {
      stale = false
      reached = await reach()
    } while (stale)
    checking = null
    clearTimeout(timer)
    misses = reached ? 0 : misses + 1
    // It may have got through just as the network went, and nothing else would check again.
    const confirm = reached && !navigator.onLine && !vouched
    update(() => {
      down = !reached
      vouched = reached && !navigator.onLine
    })
    if (!reached || confirm) schedule()
    return reached
  }

  const check = () => (checking ??= run())

  const recheck = () => {
    misses = 0
    if (checking) stale = true
    else void check()
  }

  const onOffline = () => {
    // Said at once: nearly always right, and a check corrects it in a moment when it isn't.
    update(() => {
      down = true
      vouched = false
    })
    recheck()
  }
  // A network is back, which isn't yet a connection: stays offline until the game answers.
  const onOnline = () => {
    if (down) recheck()
  }
  // A phone puts a hidden page to sleep, so what happened meanwhile may have gone unseen.
  const onVisible = () => {
    if (document.hidden) clearTimeout(timer)
    else if (!online()) recheck()
  }

  const start = () => {
    said = online()
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    if (!said) onOffline()
  }
  const stop = () => {
    window.removeEventListener('offline', onOffline)
    window.removeEventListener('online', onOnline)
    document.removeEventListener('visibilitychange', onVisible)
    clearTimeout(timer)
  }

  return {
    online,
    subscribe(onChange) {
      if (listeners.size === 0) start()
      listeners.add(onChange)
      return () => {
        listeners.delete(onChange)
        if (listeners.size === 0) stop()
      }
    },
    check,
    suspect: () => {
      if (!down) void check()
    },
  }
}

export const connection = createConnection()
