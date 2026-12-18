import type { Clock } from '@t10/domain'

/** Samples kept; the offset comes from the one with the shortest round trip (least network noise). */
const SAMPLES = 8

interface Sample {
  rttMs: number
  offsetMs: number
}

/**
 * The server's clock as seen from this device (ADR-0010 §7): `now() = local now + offset`, where each response
 * carrying `serverNow` gives `offset = serverNow − midpoint(sent, received)`. Display only: the server decides
 * every deadline, so a wrong offset can mislead the timer but never score.
 */
export class ServerClock implements Clock {
  private samples: Sample[] = []
  private offsetMs = 0

  constructor(private readonly local: Clock = { now: () => Date.now() }) {}

  now(): number {
    return this.local.now() + this.offsetMs
  }

  /** Local time, for timing a request. */
  localNow(): number {
    return this.local.now()
  }

  get offset(): number {
    return this.offsetMs
  }

  /** Records one request: local send and receive times and the server's `serverNow` (ms). */
  observe(sentAt: number, receivedAt: number, serverNow: number): void {
    if (!Number.isFinite(serverNow) || receivedAt < sentAt) return
    const rttMs = receivedAt - sentAt
    this.samples = [...this.samples, { rttMs, offsetMs: serverNow - (sentAt + rttMs / 2) }].slice(
      -SAMPLES,
    )
    let best = this.samples[0]
    for (const s of this.samples) if (best === undefined || s.rttMs < best.rttMs) best = s
    if (best) this.offsetMs = Math.round(best.offsetMs)
  }
}
