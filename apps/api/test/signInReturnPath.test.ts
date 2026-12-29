import { SignInReturnTo } from '@t10/contracts'
import { describe, expect, it } from 'vitest'
import { returnPath } from '../src/modules/identity/signInRoutes'

describe('returnPath (ADR-0019 §2, amendment 2026-12-22)', () => {
  it.each([
    ['home', '/'],
    ['daily', '/daily'],
    ['league', '/league'],
    ['stats', '/stats'],
    [undefined, '/'],
    ['challenge', '/beat'],
  ] as const)('%s → %s', (returnTo, path) => {
    expect(returnPath(returnTo)).toBe(path)
  })

  it('has a same-origin path for every allowed value', () => {
    for (const value of SignInReturnTo.options) expect(returnPath(value)).toMatch(/^\/[a-z]*$/)
  })
})
