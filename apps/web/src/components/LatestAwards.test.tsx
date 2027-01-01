import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { achievementOf } from '@t10/domain'
import type { AchievementsView } from '../data/views/types'
import { AppContext, defaultServices } from '../hooks/useApp'
import { LatestAwards } from './LatestAwards'

afterEach(cleanup)

const day = (d: number) => Date.UTC(2026, 11, d, 12)
const VIEW: AchievementsView = {
  earned: [
    { id: 'off-the-mark', earnedAt: day(9), seen: true },
    { id: 'ten-pointer', earnedAt: day(20), seen: true },
    { id: 'high-five', earnedAt: day(21), seen: false },
  ],
  progress: {},
  medals: [
    { id: 'dailies', count: 12, tier: 'bronze', earnedAt: day(22), fresh: [] },
    { id: 'film', count: 120, tier: 'silver', earnedAt: day(23), fresh: [] },
    { id: 'art', count: 3, tier: null, fresh: [] },
  ],
}

function open(load: () => Promise<AchievementsView | null>) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { achievements: load },
  )
  const { container } = render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <MemoryRouter>
        <LatestAwards />
      </MemoryRouter>
    </AppContext.Provider>,
  )
  return container
}
const links = (box: HTMLElement) =>
  within(box)
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')])

describe('LatestAwards (ADR-0045, ADR-0048)', () => {
  it('shows the two newest achievements and the newest medal, each leading to its place on the page', async () => {
    open(async () => VIEW)
    const box = await screen.findByRole('region', { name: 'Latest achievements' })
    expect(links(box)).toEqual([
      [`High five${achievementOf('high-five')?.how}`, '/achievements#high-five'],
      [`Ten-pointer${achievementOf('ten-pointer')?.how}`, '/achievements#ten-pointer'],
      ['Film fanaticSilver medal', '/achievements#medal-film'],
      ['See all achievements', '/achievements'],
    ])
  })

  it('takes the higher tier when two medals came from one round', async () => {
    const medals = VIEW.medals.map((m) => (m.tier ? { ...m, earnedAt: day(23) } : m))
    open(async () => ({ ...VIEW, medals }))
    expect(await screen.findByText('Silver medal')).toBeInTheDocument()
  })

  it('shows achievements alone before the first medal', async () => {
    open(async () => ({ ...VIEW, medals: [] }))
    const box = await screen.findByRole('region', { name: 'Latest achievements' })
    expect(links(box)).toHaveLength(3)
  })

  it.each([
    ['nothing is earned', async () => ({ ...VIEW, earned: [], medals: [] })],
    ['achievements are off', async () => null],
    ['they cannot be loaded', () => Promise.reject(new Error('offline'))],
  ])('is not there when %s', async (_, load) => {
    const container = open(load)
    await new Promise((r) => setTimeout(r))
    expect(container).toBeEmptyDOMElement()
  })
})
