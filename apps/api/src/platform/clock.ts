import type { Clock } from '@t10/domain'

export type { Clock }

export const systemClock: Clock = { now: () => Date.now() }

/** Test clock: follows `base` until frozen with set(), then only moves via advance(). */
export class ControllableClock implements Clock {
  private frozenAt: number | null = null

  constructor(private readonly base: Clock = systemClock) {}

  now(): number {
    return this.frozenAt ?? this.base.now()
  }

  get frozen(): boolean {
    return this.frozenAt !== null
  }

  set(epochMs: number): void {
    this.frozenAt = epochMs
  }

  advance(ms: number): void {
    this.frozenAt = this.now() + ms
  }

  reset(): void {
    this.frozenAt = null
  }
}
