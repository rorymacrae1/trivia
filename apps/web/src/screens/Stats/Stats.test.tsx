import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import type { AccountView } from '../../data/views/types'
import { AccountContext } from '../../hooks/useAccount'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { Stats } from './Stats'

afterEach(cleanup)

async function open(rounds: number, account: AccountView) {
  const base = await defaultServices.views.stats('2026-12-23')
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    {
      stats: async () => ({ ...base, stats: { ...base.stats, rounds } }),
      account: async () => account,
    },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <AccountContext.Provider
        value={{ account, features: { leagues: false, signIn: ['google'] }, setName: () => {} }}
      >
        <MemoryRouter initialEntries={['/stats']}>
          <Stats />
        </MemoryRouter>
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
}

describe('Stats: saving progress (ADR-0019)', () => {
  it('asks a guest to sign in, with and without rounds', async () => {
    for (const rounds of [0, 3]) {
      await open(rounds, { kind: 'guest', name: 'BraveOtter42', streak: 0, logins: [] })
      expect(await screen.findByRole('heading', { name: 'Save your progress' })).toBeInTheDocument()
      cleanup()
    }
  })

  it('leaves a signed-in player alone: their account is in the header', async () => {
    await open(3, { kind: 'registered', name: 'Quiz_Rory', streak: 2, logins: ['google'] })
    await screen.findByRole('heading', { name: 'Stats' })
    expect(screen.queryByRole('heading', { name: /^Save your/ })).not.toBeInTheDocument()
  })
})
