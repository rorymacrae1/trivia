import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NameShuffle } from '../data/views/types'
import { AccountContext } from '../hooks/useAccount'
import { AppContext, defaultServices } from '../hooks/useApp'
import { NamePicker } from './NamePicker'

afterEach(cleanup)

function open(shuffleName: () => Promise<NameShuffle>) {
  const setName = vi.fn()
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { shuffleName },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <AccountContext.Provider value={{ account: null, features: null, setName }}>
        <NamePicker label="Your name" name="BraveOtter42" />
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
  return setName
}
const press = () => userEvent.click(screen.getByRole('button', { name: 'Shuffle name' }))

describe('NamePicker', () => {
  it('tells screen readers the new name at once, and settles on it', async () => {
    const setName = open(async () => ({ ok: true, name: 'LuckyYak77' }))
    await press()
    expect(screen.getByRole('status')).toHaveTextContent(/^LuckyYak77$/)
    expect(setName).toHaveBeenCalledWith('LuckyYak77')
    await vi.waitFor(() =>
      expect(screen.getByRole('status').parentElement).toHaveTextContent(/^LuckyYak77$/),
    )
  })

  it('asks once while a name is on its way, and keeps focus', async () => {
    let answer: (r: NameShuffle) => void = () => {}
    const shuffleName = vi.fn(() => new Promise<NameShuffle>((resolve) => (answer = resolve)))
    open(shuffleName)
    await press()
    await press()
    expect(shuffleName).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Shuffle name' })).toHaveFocus()
    await act(async () => answer({ ok: true, name: 'LuckyYak77' }))
  })

  it('keeps the name and says why when there is no new one', async () => {
    const shuffleName = vi
      .fn<() => Promise<NameShuffle>>()
      .mockResolvedValueOnce({ ok: false, reason: 'busy' })
      .mockRejectedValueOnce(new Error('offline'))
    const setName = open(shuffleName)
    await press()
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in an hour')
    await press()
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't get a new name")
    expect(screen.getByRole('status')).toHaveTextContent('BraveOtter42')
    expect(setName).not.toHaveBeenCalled()
  })
})
