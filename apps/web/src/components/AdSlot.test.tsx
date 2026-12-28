import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Features } from '@t10/contracts'
import { AccountContext } from '../hooks/useAccount'
import { AdSlot } from './AdSlot'

afterEach(cleanup)

const BASE: Features = { leagues: false, signIn: [] }
const slot = () => screen.queryByRole('complementary', { name: 'Advertisement' })

function open(features: Features | null) {
  render(
    <AccountContext.Provider value={{ account: null, features, setName: () => {} }}>
      <AdSlot />
    </AccountContext.Provider>,
  )
}

describe('AdSlot (ADR-0033)', () => {
  it('shows a labelled sample when the server switches it on', () => {
    open({ ...BASE, testAds: true })
    expect(slot()).toHaveTextContent('Sample advert')
  })

  it.each<[string, Features | null]>([
    ['switched off', { ...BASE, testAds: false }],
    ['the server is older than ads', BASE],
    ['features are still loading', null],
  ])('shows nothing when %s', (_, features) => {
    open(features)
    expect(slot()).not.toBeInTheDocument()
  })

  it('shows nothing outside the main shell, where rounds are played', () => {
    render(<AdSlot />)
    expect(slot()).not.toBeInTheDocument()
  })
})
