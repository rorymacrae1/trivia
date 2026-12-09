import { describe, expect, it } from 'vitest'
import { ControllableClock } from '../src/platform/clock'

const T0 = Date.parse('2026-12-09T10:00:00Z')

describe('ControllableClock', () => {
  it('follows the base clock until frozen', () => {
    let base = T0
    const clock = new ControllableClock({ now: () => base })
    expect(clock.now()).toBe(T0)
    base += 500
    expect(clock.now()).toBe(T0 + 500)
    expect(clock.frozen).toBe(false)
  })

  it('set freezes, advance moves forward, reset returns to the base clock', () => {
    let base = T0
    const clock = new ControllableClock({ now: () => base })
    clock.set(T0 + 60_000)
    base += 10_000
    expect(clock.now()).toBe(T0 + 60_000)
    expect(clock.frozen).toBe(true)
    clock.advance(1_500)
    expect(clock.now()).toBe(T0 + 61_500)
    clock.reset()
    expect(clock.now()).toBe(base)
    expect(clock.frozen).toBe(false)
  })

  it('advance from unfrozen freezes at base + ms', () => {
    const clock = new ControllableClock({ now: () => T0 })
    clock.advance(250)
    expect(clock.now()).toBe(T0 + 250)
    expect(clock.frozen).toBe(true)
  })
})
