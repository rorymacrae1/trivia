import type { FastifyInstance } from 'fastify'

/** Below this many answers in a window, one slow request would look like a slow service. */
export const MIN_SAMPLES = 30
export const WINDOW_MS = 10 * 60_000

export interface LatencyWindow {
  p95Ms: number
  requests: number
}

export interface LatencyMonitor {
  record(ms: number): void
  /** The window since the last call, and starts a new one. Null when there were too few requests to judge. */
  take(): LatencyWindow | null
}

export function createLatencyMonitor(minSamples: number = MIN_SAMPLES): LatencyMonitor {
  let samples: number[] = []
  return {
    record: (ms) => void samples.push(ms),
    take() {
      const window = samples.sort((a, b) => a - b)
      samples = []
      if (window.length < minSamples) return null
      const p95 = window[Math.ceil(window.length * 0.95) - 1] ?? 0
      return { p95Ms: Math.round(p95), requests: window.length }
    },
  }
}

/** Times every `/api/v1` answer except sign-in, which waits on Google and says nothing about this service. */
export function recordLatency(app: FastifyInstance, monitor: LatencyMonitor): void {
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url
    if (!route?.startsWith('/api/v1/') || route.startsWith('/api/v1/auth/')) return
    monitor.record(reply.elapsedTime)
  })
}
