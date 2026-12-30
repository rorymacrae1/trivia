import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NameChoice, NameShuffle } from '../data/views/types'
import { AccountContext } from '../hooks/useAccount'
import { AppContext, defaultServices } from '../hooks/useApp'
import { NamePicker } from './NamePicker'

afterEach(cleanup)

function open(
  shuffleName: () => Promise<NameShuffle>,
  chooseName: (name: string) => Promise<NameChoice> = async () => ({ ok: false, reason: 'busy' }),
  league: 'main' | 'private' = 'main',
) {
  const setName = vi.fn()
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { shuffleName, chooseName },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <AccountContext.Provider value={{ account: null, features: null, setName }}>
        <NamePicker league={league} label="Your name" name="BraveOtter42" />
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
    expect(setName).toHaveBeenCalledWith('LuckyYak77', 'main')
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

  const shuffled = async (): Promise<NameShuffle> => ({ ok: true, name: 'LuckyYak77' })
  const typeName = async (name: string) => {
    await userEvent.click(screen.getByRole('button', { name: 'Choose a name' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'New name' }), name)
    await userEvent.click(screen.getByRole('button', { name: 'Save name' }))
  }

  it('saves a typed name and goes back to the buttons', async () => {
    const chooseName = vi.fn(async (name: string): Promise<NameChoice> => ({ ok: true, name }))
    const setName = open(shuffled, chooseName)
    await typeName(' QuizFox7')
    expect(chooseName).toHaveBeenCalledWith('QuizFox7', 'main')
    expect(setName).toHaveBeenCalledWith('QuizFox7', 'main')
    expect(screen.getByRole('status')).toHaveTextContent('QuizFox7')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Choose a name' })).toHaveFocus(),
    )
  })

  it('saves a name for private leagues only (ADR-0042)', async () => {
    const chooseName = vi.fn(async (name: string): Promise<NameChoice> => ({ ok: true, name }))
    const shuffleName = vi.fn(shuffled)
    const setName = open(shuffleName, chooseName, 'private')
    expect(screen.getByRole('group', { name: 'Your name' })).toHaveTextContent(
      'Only players in your private leagues see this',
    )
    await press()
    expect(shuffleName).toHaveBeenCalledWith('private')
    expect(setName).toHaveBeenCalledWith('LuckyYak77', 'private')
    await typeName('QuizFox7')
    expect(chooseName).toHaveBeenCalledWith('QuizFox7', 'private')
    expect(setName).toHaveBeenLastCalledWith('QuizFox7', 'private')
  })

  it('says what fits before asking the server', async () => {
    const chooseName = vi.fn<(name: string) => Promise<NameChoice>>()
    open(shuffled, chooseName)
    await typeName('Emma2014')
    expect(screen.getByRole('alert')).toHaveTextContent('3 numbers at most')
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(/3 numbers at most/)
    expect(chooseName).not.toHaveBeenCalled()
  })

  it('says that names have no spaces, before and after one is typed', async () => {
    const chooseName = vi.fn<(name: string) => Promise<NameChoice>>()
    open(shuffled, chooseName)
    await typeName('Quiz Fox')
    expect(screen.getByText(/keep it friendly/)).toHaveTextContent('No spaces')
    expect(screen.getByRole('alert')).toHaveTextContent('No spaces')
    expect(chooseName).not.toHaveBeenCalled()
  })

  it.each([
    ['taken', 'already has that name'],
    ['refused', "isn't allowed"],
    ['made-up-only', 'only use made-up ones'],
    ['busy', 'Try again in an hour'],
  ] as const)('keeps what was typed when the name is %s', async (reason, message) => {
    const setName = open(shuffled, async () => ({ ok: false, reason }))
    await typeName('QuizFox7')
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('textbox')).toHaveValue('QuizFox7')
    expect(setName).not.toHaveBeenCalled()
  })
})
