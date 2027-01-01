import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import type { AccountView, AchievementsView } from '../../data/views/types'
import { AccountContext } from '../../hooks/useAccount'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { Stats } from './Stats'

afterEach(cleanup)

async function open(
  rounds: number,
  account: AccountView,
  achievements: AchievementsView | null = null,
) {
  const base = await defaultServices.views.stats('2026-12-23')
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    {
      stats: async () => ({ ...base, stats: { ...base.stats, rounds } }),
      account: async () => account,
      achievements: async () => achievements,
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

describe('Stats: achievements (ADR-0045)', () => {
  const GUEST: AccountView = { kind: 'guest', name: 'BraveOtter42', streak: 0, logins: [] }
  const at = (id: AchievementsView['earned'][number]['id'], earnedAt: number) => ({
    id,
    earnedAt,
    seen: true,
  })

  it('shows how many and the latest three, newest first, then the latest medal', async () => {
    await open(3, GUEST, {
      earned: [
        at('off-the-mark', 1),
        at('top-of-the-list', 2),
        at('six-for-six', 3),
        at('high-five', 4),
      ],
      progress: {},
      medals: [{ id: 'film', count: 30, tier: 'bronze', earnedAt: 5, fresh: [] }],
    })
    const section = await screen.findByRole('region', { name: 'Achievements: 4 of 37' })
    expect([...section.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      expect.stringContaining('High five'),
      expect.stringContaining('Six for six'),
      expect.stringContaining('Top of the list'),
      'Film fanaticBronze medal',
    ])
    expect(screen.getByRole('link', { name: 'See all achievements' })).toHaveAttribute(
      'href',
      '/achievements',
    )
  })

  it('says how to start when there are none', async () => {
    await open(3, GUEST, { earned: [], progress: {}, medals: [] })
    expect(
      await screen.findByText('Finish a timed round to earn your first achievement.'),
    ).toBeInTheDocument()
  })

  it('leaves them out while they are off', async () => {
    await open(3, GUEST)
    await screen.findByRole('heading', { name: 'Stats' })
    expect(screen.queryByText(/Achievements/)).toBeNull()
  })
})
