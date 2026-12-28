import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReportOutcome } from '../../data/views/types'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { ReportProblem } from './ReportProblem'

vi.mock('../../data/source', () => ({ DATA_SOURCE: 'api' }))
afterEach(cleanup)

function open(reportProblem: () => Promise<ReportOutcome>, state: unknown = { page: 'results' }) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { reportProblem },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <MemoryRouter initialEntries={[{ pathname: '/report', state }]}>
        <ReportProblem />
      </MemoryRouter>
    </AppContext.Provider>,
  )
}
const title = () => screen.getByRole('textbox', { name: 'What went wrong?' })
const details = () => screen.getByRole('textbox', { name: 'What happened?' })
const send = () => userEvent.click(screen.getByRole('button', { name: 'Send report' }))
async function fill() {
  await userEvent.type(title(), 'Timer stopped')
  await userEvent.type(details(), 'It froze at 0:12')
}

describe('ReportProblem (ADR-0038)', () => {
  it('sends the report with the page it came from, then says thanks', async () => {
    const reportProblem = vi.fn(async () => ({ ok: true as const }))
    open(reportProblem)
    expect(screen.getByText(/the page you came from \(round results\)/)).toBeVisible()
    await fill()
    await send()
    expect(reportProblem).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Timer stopped',
        details: 'It froze at 0:12',
        page: 'results',
      }),
    )
    expect(await screen.findByRole('heading', { name: "Thanks, we've got it" })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Report something else' }))
    expect(title()).toHaveValue('')
  })

  it('asks for both parts, one at a time', async () => {
    const reportProblem = vi.fn(async () => ({ ok: true as const }))
    open(reportProblem, null)
    await send()
    expect(title()).toHaveFocus()
    expect(title()).toHaveAccessibleDescription('Say what went wrong in a few words.')
    await userEvent.type(title(), 'Timer')
    await send()
    expect(details()).toHaveFocus()
    expect(details()).toBeInvalid()
    expect(reportProblem).not.toHaveBeenCalled()
  })

  it.each([
    [
      'a refusal',
      async () => ({ ok: false as const, reason: 'busy' as const }),
      /a lot of reports/,
    ],
    ['no answer', async () => Promise.reject(new Error('offline')), /didn't send/],
  ])('keeps what was typed after %s', async (_name, reportProblem, message) => {
    open(reportProblem)
    await fill()
    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(details()).toHaveValue('It froze at 0:12')
    expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled()
  })
})
