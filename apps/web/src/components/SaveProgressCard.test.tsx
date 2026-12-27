import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Features } from '@t10/contracts'
import type { AccountView } from '../data/views/types'
import { AccountContext } from '../hooks/useAccount'
import { SaveProgressCard } from './SaveProgressCard'

afterEach(cleanup)

const ON: Features = { leagues: true, signIn: ['google'] }

function open(account: AccountView | null, features: Features | null = ON) {
  render(
    <AccountContext.Provider value={{ account, features, setName: () => {} }}>
      <SaveProgressCard returnTo="daily" />
    </AccountContext.Provider>,
  )
}

describe('SaveProgressCard', () => {
  it('names a streak worth saving', () => {
    open({ kind: 'guest', name: 'BraveOtter42', streak: 3, logins: [] })
    expect(screen.getByRole('heading', { name: 'Save your 3-day streak' })).toBeInTheDocument()
    expect(screen.getByText(/monthly leagues/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
  })

  it('says progress with no streak yet, and leaves leagues out when they are off', () => {
    open(
      { kind: 'guest', name: 'BraveOtter42', streak: 1, logins: [] },
      { leagues: false, signIn: ['google'] },
    )
    expect(screen.getByRole('heading', { name: 'Save your progress' })).toBeInTheDocument()
    expect(screen.queryByText(/monthly leagues/)).not.toBeInTheDocument()
  })

  const OFF: Features = { leagues: false, signIn: [] }
  it.each<[string, AccountView | null, Features]>([
    [
      'a signed-in player',
      { kind: 'registered', name: 'Quiz_Rory', streak: 5, logins: ['google'] },
      ON,
    ],
    ['no sign-in on the server', { kind: 'guest', name: null, streak: 0, logins: [] }, OFF],
    ['an account still loading', null, ON],
  ])('shows nothing for %s', (_, account, features) => {
    open(account, features)
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })
})
