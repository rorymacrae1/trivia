import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { Stats } from './Stats'

afterEach(cleanup)

async function open(rounds: number, path: string) {
  const base = await defaultServices.views.stats('2026-12-23')
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { stats: async () => ({ ...base, stats: { ...base.stats, rounds } }) },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <MemoryRouter initialEntries={[path]}>
        <Stats />
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

describe('Stats: coming back from Google (ADR-0019 §2)', () => {
  it.each([
    ['linked', /You're signed in\. Your rounds/],
    ['existing', /Rounds played here as a guest weren't added/],
    ['cancelled', /Sign-in was cancelled/],
    ['busy', /Lots of people are signing in/],
    ['failed', /Sign-in didn't work/],
  ])('says how sign-in went (%s), with and without rounds', async (result, text) => {
    for (const rounds of [0, 3]) {
      await open(rounds, `/stats?signin=${result}`)
      expect(await screen.findByRole('status')).toHaveTextContent(text)
      cleanup()
    }
  })

  it('shows no notice without ?signin=', async () => {
    await open(0, '/stats')
    await screen.findByRole('heading', { name: 'Stats' })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
