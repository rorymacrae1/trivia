import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AchievementId } from '@t10/domain'
import { AppContext, defaultServices } from '../hooks/useApp'
import type { AchievementsView } from '../data/views/types'
import { AchievementNews } from './AchievementNews'

afterEach(cleanup)

const NOW = 1_000
const earned = (id: AchievementId, earnedAt = NOW, seen = false) => ({ id, earnedAt, seen })

function open(list: AchievementsView['earned'] | null | Error, ready = true) {
  const achievementsSeen = vi.fn(async () => {})
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    {
      achievements: async () => {
        if (list instanceof Error) throw list
        return list && { earned: list, progress: {} }
      },
      achievementsSeen,
    },
  )
  const tree = (ready: boolean) => (
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <MemoryRouter>
        <AchievementNews ready={ready} />
      </MemoryRouter>
    </AppContext.Provider>
  )
  const { rerender } = render(tree(ready))
  return { achievementsSeen, finish: () => rerender(tree(true)) }
}

const news = () => screen.getByRole('status')

describe('AchievementNews (ADR-0045)', () => {
  it('names the one just earned, says what it means, and marks it as seen', async () => {
    const { achievementsSeen } = open([earned('off-the-mark', 1, true), earned('ten-pointer')])
    await waitFor(() =>
      expect(news()).toHaveTextContent(
        'Achievement earned: Ten-pointer. Number ten is the hardest to find, and worth the most.',
      ),
    )
    expect(news()).not.toHaveTextContent('more')
    expect(news().querySelectorAll('svg')).toHaveLength(1)
    await waitFor(() =>
      expect(achievementsSeen).toHaveBeenCalledExactlyOnceWith(['ten-pointer']),
    )
  })

  it('names the rarest of several and links to the rest', async () => {
    const { achievementsSeen } = open([
      earned('off-the-mark', 1, true),
      earned('top-of-the-list'),
      earned('bounce-back'),
      earned('six-for-six'),
    ])
    await waitFor(() => expect(news()).toHaveTextContent('Achievement earned: Bounce back.'))
    expect(screen.getByRole('link', { name: 'And 2 more' })).toHaveAttribute(
      'href',
      '/achievements',
    )
    await waitFor(() =>
      expect(achievementsSeen).toHaveBeenCalledExactlyOnceWith([
        'top-of-the-list',
        'bounce-back',
        'six-for-six',
      ]),
    )
  })

  it('says everything from before achievements once, as a single message', async () => {
    open([earned('off-the-mark', 1), earned('high-five', 2), earned('ten-pointer')])
    await waitFor(() =>
      expect(news()).toHaveTextContent(
        "You've already earned 3 achievements. We counted the rounds you've played so far.",
      ),
    )
    expect(screen.getByRole('link', { name: 'See them' })).toHaveAttribute('href', '/achievements')
    expect(news()).not.toHaveTextContent('Ten-pointer')
  })

  it("names a new player's first ones, all from one round", async () => {
    open([earned('off-the-mark'), earned('ten-pointer')])
    await waitFor(() => expect(news()).toHaveTextContent('Achievement earned: Ten-pointer.'))
    expect(screen.getByRole('link', { name: 'And 1 more' })).toBeInTheDocument()
  })

  it("waits for the score to finish building up, and isn't marked as seen before then", async () => {
    const { achievementsSeen, finish } = open([earned('ten-pointer')], false)
    await new Promise((r) => setTimeout(r, 20))
    expect(news()).toBeEmptyDOMElement()
    expect(achievementsSeen).not.toHaveBeenCalled()
    finish()
    await waitFor(() => expect(news()).toHaveTextContent('Ten-pointer'))
    await waitFor(() => expect(achievementsSeen).toHaveBeenCalledOnce())
  })

  it.each([
    ['nothing new', [earned('ten-pointer', 1, true)]],
    ['achievements off', null],
    ['a failure', new Error('offline')],
  ])('says nothing for %s', async (_, list) => {
    const { achievementsSeen } = open(list)
    await new Promise((r) => setTimeout(r, 20))
    expect(news()).toBeEmptyDOMElement()
    expect(achievementsSeen).not.toHaveBeenCalled()
  })
})
