import type { FastifyInstance } from 'fastify'

/**
 * Runs `pass` every `intervalMs` in this process: one pass at a time (a slow pass skips ticks, never overlaps),
 * errors logged, the timer never keeps the process alive, and close() waits for the pass in flight.
 * `intervalMs <= 0` disables it (integration tests drive the passes directly).
 */
export function startTicker(
  app: FastifyInstance,
  name: string,
  intervalMs: number,
  pass: () => Promise<void>,
  onError?: (err: unknown) => void,
): void {
  if (intervalMs <= 0) return
  let inFlight: Promise<void> | null = null
  const timer = setInterval(() => {
    if (inFlight) return
    inFlight = pass()
      .catch((err: unknown) => {
        app.log.error({ err, ticker: name }, `${name} failed`)
        onError?.(err)
      })
      .finally(() => {
        inFlight = null
      })
  }, intervalMs)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
    await inFlight
  })
}
