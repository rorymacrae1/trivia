import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalProgressRepository } from '../../data/repositories/local'
import { LocalQuestionRepository } from '../../data/repositories/localQuestions'
import { LocalViews } from '../../data/views/local'
import { noHistoryImport } from '../../hooks/historyImport'
import { LocalRounds } from '../../hooks/rounds/local'
import { AppContext, type AppServices } from '../../hooks/useApp'
import { UnlimitedSetup } from './UnlimitedSetup'

afterEach(cleanup)

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)
const progress = new LocalProgressRepository()
const questions = new LocalQuestionRepository()

/** A bank that answers the count only when released: a large bank takes a moment to load. */
function slowViews() {
  const base = new LocalViews(questions, progress)
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const views = Object.create(base) as LocalViews
  views.countUnlimited = async (filter) => {
    await gate
    return base.countUnlimited(filter)
  }
  return { views, release }
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function mount(views: LocalViews, over: Partial<AppServices> = {}) {
  const services: AppServices = {
    progress,
    views,
    rounds: new LocalRounds({ questions, progress, clock: { now: () => NOW } }),
    historyImport: noHistoryImport,
    clock: { now: () => NOW },
    ...over,
  }
  render(
    <AppContext.Provider value={services}>
      <MemoryRouter initialEntries={['/unlimited']}>
        <Routes>
          <Route path="/unlimited" element={<UnlimitedSetup />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

describe('UnlimitedSetup', () => {
  it('a Start that fails (offline) says so and can be pressed again, instead of staying disabled', async () => {
    const base = new LocalViews(questions, progress)
    let fail = true
    const flaky = Object.create(progress) as LocalProgressRepository
    flaky.saveSettings = async (s) => {
      if (fail) throw new TypeError('Failed to fetch')
      return progress.saveSettings(s)
    }
    mount(base, { progress: flaky })
    const user = userEvent.setup()
    const start = await screen.findByRole('button', { name: 'Start round' })
    await waitFor(() => expect(start).toBeEnabled())
    await user.click(start)
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't start the round")
    expect(start).toBeEnabled()
    fail = false
    await user.click(start)
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/play/unl-mixed/intro'),
    )
  })

  it('categories that fail to load say so, with a retry, rather than a silently disabled Start', async () => {
    const base = new LocalViews(questions, progress)
    let fail = true
    const views = Object.create(base) as LocalViews
    views.categories = async () => {
      if (fail) throw new TypeError('Failed to fetch')
      return base.categories()
    }
    mount(views)
    const user = userEvent.setup()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't load the categories")
    expect(screen.getByRole('button', { name: 'Start round' })).toBeDisabled()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start round' })).toBeEnabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('too few questions in the chosen categories blocks Start and says to add one', async () => {
    // Stubbed, so the test doesn't depend on how many easy questions a real category has (ADR-0032).
    const base = new LocalViews(questions, progress)
    const views = Object.create(base) as LocalViews
    views.countUnlimited = async () => 3
    mount(views)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Start round' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not enough questions in those categories. Add another category.',
    )
    // Easy has fewer questions, so it says so (ADR-0032).
    await user.click(screen.getByRole('radio', { name: 'Easy' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not enough easy questions')
    expect(screen.queryByTestId('where')).not.toBeInTheDocument()
  })

  it('a Start click made while the question count is still loading is not lost', async () => {
    const { views, release } = slowViews()
    const services: AppServices = {
      progress,
      views,
      rounds: new LocalRounds({ questions, progress, clock: { now: () => NOW } }),
      historyImport: noHistoryImport,
      clock: { now: () => NOW },
    }
    render(
      <AppContext.Provider value={services}>
        <MemoryRouter initialEntries={['/unlimited']}>
          <Routes>
            <Route path="/unlimited" element={<UnlimitedSetup />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </AppContext.Provider>,
    )
    const user = userEvent.setup()
    const start = await screen.findByRole('button', { name: 'Start round' })
    await waitFor(() => expect(start).toBeEnabled())
    await user.click(start)
    // Nothing has happened yet: the count is not in.
    expect(screen.queryByTestId('where')).not.toBeInTheDocument()
    release()
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/play/unl-mixed/intro'),
    )
  })
})
