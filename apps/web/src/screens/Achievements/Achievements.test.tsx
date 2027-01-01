import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AccountView, AchievementsView } from '../../data/views/types'
import { AccountContext } from '../../hooks/useAccount'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { Achievements } from './Achievements'

afterEach(cleanup)

const VIEW: AchievementsView = {
  earned: [
    { id: 'off-the-mark', earnedAt: Date.UTC(2026, 11, 9, 12), seen: true },
    { id: 'ten-pointer', earnedAt: Date.UTC(2026, 11, 20, 12), seen: false },
  ],
  progress: {
    'all-rounder': { current: 8, target: 13 },
    'high-five': { current: 0, target: 5 },
    'tengle-immortal': { current: 40, target: 1000 },
  },
  medals: [],
}

function open(view: AchievementsView | null, kind: AccountView['kind'] = 'guest', hash = '') {
  const account: AccountView = { kind, name: 'BraveOtter42', streak: 6, logins: [] }
  const achievementsSeen = vi.fn(async () => {})
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { achievements: async () => view, account: async () => account, achievementsSeen },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <AccountContext.Provider
        value={{ account, features: { leagues: false, signIn: ['google'] }, setName: () => {} }}
      >
        <MemoryRouter initialEntries={[`/achievements${hash}`]}>
          <Achievements />
        </MemoryRouter>
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
  return achievementsSeen
}
const row = async (name: string) =>
  (await screen.findByRole('heading', { name })).closest('li') as HTMLElement

describe('Achievements page (ADR-0045)', () => {
  it('each has its icon: in colour once earned, an outline before', async () => {
    open(VIEW)
    const item = async (name: string) =>
      (await screen.findByRole('heading', { name })).closest('li') as HTMLElement
    expect((await item('Ten-pointer')).querySelectorAll('svg clipPath')).toHaveLength(1)
    const later = await item('Hard to beat')
    expect(later.querySelectorAll('svg')).toHaveLength(1)
    expect(later.querySelectorAll('svg clipPath')).toHaveLength(0)
  })

  it('lists all 37 in six groups, with how to earn each', async () => {
    open(VIEW)
    expect(await screen.findByText('2 of 37 earned')).toBeInTheDocument()
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent)
        .slice(0, 6),
    ).toEqual([
      'Getting going',
      'Great answers',
      'Great rounds',
      'Turning up',
      'Going the distance',
      'In the league',
    ])
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(37)
    expect(await row('Six for six')).toHaveTextContent('Score on all six questions in a round')
  })

  it('shows the date of an earned one, and how far along a total is', async () => {
    open(VIEW)
    expect(await row('Ten-pointer')).toHaveTextContent('Earned 20 Dec 2026')
    expect(await row('All-rounder')).toHaveTextContent('8 of 13 categories')
    expect(await row('Tengle immortal')).toHaveTextContent('40 of 1,000 rounds')
  })

  it('never counts towards a streak, and says nothing about a total not started', async () => {
    open(VIEW)
    for (const name of ['Warming up', 'On a roll', 'In full flow', 'Full circle', 'High five'])
      expect(within(await row(name)).queryByText(/\d+ of \d+/)).toBeNull()
  })

  it.each([
    ['#ten-pointer', 'Ten-pointer'],
    ['#medal-film', 'Film fanatic'],
  ])('a link to %s leads to it once the list is there', async (hash, name) => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const medals = [{ id: 'film' as const, count: 30, tier: 'bronze' as const, fresh: [] }]
    open({ ...VIEW, medals }, 'guest', hash)
    const target = await row(name)
    await waitFor(() => expect(target).toHaveFocus())
    expect(scrollIntoView.mock.contexts).toEqual([target])
  })

  it('marks what it shows as seen', async () => {
    const seen = open(VIEW)
    await row('Ten-pointer')
    await waitFor(() => expect(seen).toHaveBeenCalledExactlyOnceWith(['ten-pointer']))
  })

  it('tells a guest where they are kept, and a signed-in player nothing', async () => {
    const note = 'These are kept in this browser. Sign in to keep them on any device.'
    open(VIEW)
    expect(await screen.findByText(note)).toBeInTheDocument()
    cleanup()
    open(VIEW, 'registered')
    await row('Ten-pointer')
    expect(screen.queryByText(note)).toBeNull()
  })

  it('says that Relaxed rounds do not count', async () => {
    open(VIEW)
    expect(await screen.findByText("Relaxed rounds don't count towards these.")).toBeInTheDocument()
  })

  it('offers a guest nothing to keep before the first one', async () => {
    open({ earned: [], progress: {}, medals: [] })
    expect(await screen.findByText('0 of 37 earned')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Keep your achievements' })).toBeNull()
  })

  it('medals: the tier, the count and what the next one takes', async () => {
    const seen = open({
      ...VIEW,
      medals: [
        { id: 'top-10-answers', count: 5204, tier: 'diamond', fresh: [] },
        { id: 'geography', count: 131, tier: 'silver', fresh: ['medal-geography-silver'] },
        { id: 'music', count: 1, tier: null, fresh: [] },
      ],
    })
    expect(await row('Geography guru')).toHaveTextContent(
      'Find Top 10 answers about geographySilver medal131 answers · 250 for Gold',
    )
    expect(await row('Music maestro')).toHaveTextContent('music1 answer · 25 for Bronze')
    expect(await row('Top 10 answers')).toHaveTextContent(/Diamond medal5,204 answers$/)
    expect(screen.getByRole('link', { name: '2 of 3 medals' })).toHaveAttribute('href', '#medals')
    await waitFor(() =>
      expect(seen).toHaveBeenCalledExactlyOnceWith(['ten-pointer', 'medal-geography-silver']),
    )
  })

  it('leaves medals out while the server has none', async () => {
    open(VIEW)
    await row('Ten-pointer')
    expect(screen.queryByRole('heading', { name: 'Medals' })).toBeNull()
    expect(screen.queryByRole('link', { name: /medals/ })).toBeNull()
  })

  it('is not a page while achievements are off', async () => {
    open(null)
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})
