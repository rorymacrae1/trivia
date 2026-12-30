import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AchievementsView, MedalView } from '../data/views/types'
import { AppContext, defaultServices } from '../hooks/useApp'
import { ShownMedals } from './ShownMedals'

afterEach(cleanup)

const medal = (id: MedalView['id'], tier: MedalView['tier']): MedalView => ({
  id,
  tier,
  count: 30,
  fresh: [],
})
const VIEW: AchievementsView = {
  earned: [],
  progress: {},
  medals: [
    medal('film', 'gold'),
    medal('art', 'bronze'),
    medal('sport', 'silver'),
    medal('music', 'bronze'),
    medal('science', null),
  ],
  shownMedals: ['film'],
}

function open(view: AchievementsView | null, showMedals = vi.fn(async () => {})) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { achievements: async () => view, showMedals },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <ShownMedals />
    </AppContext.Provider>,
  )
  return showMedals
}
const box = (name: string) => screen.findByRole('checkbox', { name })

describe('ShownMedals (ADR-0048 §8)', () => {
  it('offers the medals earned, and saves up to three in the order chosen', async () => {
    const save = open(VIEW)
    expect(await box('Film fanatic, Gold medal')).toBeChecked()
    expect(screen.getAllByRole('checkbox')).toHaveLength(4)
    await userEvent.click(await box('Sporting genius, Silver medal'))
    expect(save).toHaveBeenLastCalledWith(['film', 'sport'])
    await userEvent.click(await box('Art aficionado, Bronze medal'))
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(['film', 'sport', 'art']))
    expect(await box('Music maestro, Bronze medal')).toBeDisabled()
    await userEvent.click(await box('Film fanatic, Gold medal'))
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(['sport', 'art']))
    expect(await box('Music maestro, Bronze medal')).toBeEnabled()
  })

  it('goes back to what is saved when saving fails, and says so', async () => {
    open(
      VIEW,
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    await userEvent.click(await box('Film fanatic, Gold medal'))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save")
    expect(await box('Film fanatic, Gold medal')).toBeChecked()
  })

  it('is not there without a medal, from an older server, or while achievements are off', async () => {
    const older = { ...VIEW }
    delete older.shownMedals
    for (const view of [{ ...VIEW, medals: [medal('film', null)] }, older, null]) {
      open(view)
      await new Promise((r) => setTimeout(r))
      expect(screen.queryByRole('group')).toBeNull()
      cleanup()
    }
  })
})
