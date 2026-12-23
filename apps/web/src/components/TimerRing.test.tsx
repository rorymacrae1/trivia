import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TimerRing } from './TimerRing'

afterEach(cleanup)

const classAt = (ms: number) =>
  render(<TimerRing remainingMs={ms} totalMs={90_000} />).container.firstElementChild?.className ??
  ''

describe('TimerRing beat', () => {
  it('starts a new beat with each of the last ten seconds, and only then', () => {
    expect(classAt(10_500)).not.toMatch(/beat/)
    expect(classAt(10_000)).toMatch(/beatEven/)
    expect(classAt(9_000)).toMatch(/beatOdd/)
    // Still the same second: the beat is not restarted.
    expect(classAt(8_200)).toBe(classAt(9_000))
    expect(classAt(0)).not.toMatch(/beat/)
  })
})
