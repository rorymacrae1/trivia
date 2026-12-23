import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Features } from '@t10/contracts'
import type { AccountView } from '../data/views/types'
import { AccountContext } from '../hooks/useAccount'
import { AppContext, defaultServices } from '../hooks/useApp'
import { AccountMenu, returnToFor, SIGNED_OUT_URL } from './AccountMenu'

const ON: Features = { leagues: true, signIn: ['google'] }

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(account: AccountView | null, features: Features | null = ON, over: object = {}) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    over,
  )
  function Host() {
    const [state, setState] = useState(account)
    const setName = (name: string) => setState((a) => (a ? { ...a, name } : a))
    return (
      <AccountContext.Provider value={{ account: state, features, setName }}>
        <AccountMenu />
        <output aria-label="Header name">{state?.name}</output>
      </AccountContext.Provider>
    )
  }
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <MemoryRouter initialEntries={['/stats']}>
        <Host />
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

const guest: AccountView = { kind: 'guest', name: 'BraveOtter42', streak: 0, logins: [] }
const signed: AccountView = { kind: 'registered', name: 'Quiz_Rory', streak: 3, logins: ['google'] }

describe('AccountMenu', () => {
  it('shows nothing without sign-in on the server, or before the account loads', () => {
    open(guest, { leagues: false, signIn: [] })
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    cleanup()
    open(null)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('offers a guest sign-in, coming back to the page they are on', async () => {
    const startSignIn = vi.fn(() => new Promise<string>(() => {}))
    open(guest, ON, { startSignIn })
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('heading', { name: 'Save your progress' })).toBeVisible()
    expect(screen.getByText(/weekly leagues/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(startSignIn).toHaveBeenCalledWith('google', 'stats', false)
  })

  it('shows the signed-in name and saves a new one everywhere', async () => {
    const updateUsername = vi.fn(async (name: string) => ({ ok: true as const, name }))
    open(signed, ON, { updateUsername })
    await userEvent.click(screen.getByRole('button', { name: 'Account: Quiz_Rory' }))
    // The title, not the name field: no phone keyboard on open.
    expect(screen.getByRole('heading', { name: 'Your account' })).toHaveFocus()
    const input = screen.getByRole('textbox', { name: 'Your name' })
    expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled()
    await userEvent.clear(input)
    await userEvent.type(input, 'Trivia_Ace')
    await userEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Saved.')).toHaveAttribute('role', 'status')
    expect(updateUsername).toHaveBeenCalledWith('Trivia_Ace')
    expect(screen.getByLabelText('Header name')).toHaveTextContent('Trivia_Ace')
  })

  it('says how the player signs in, and adds only the ways they lack', async () => {
    const startSignIn = vi.fn(() => new Promise<string>(() => {}))
    open(signed, { leagues: true, signIn: ['google', 'apple', 'email'] }, { startSignIn })
    await userEvent.click(screen.getByRole('button', { name: 'Account: Quiz_Rory' }))
    expect(screen.getByText(/^You sign in with Google\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add Google' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add email' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Add Apple' }))
    expect(startSignIn).toHaveBeenCalledWith('apple', 'stats', true)
  })

  it('offers nothing to add once every way is there', async () => {
    open(
      { ...signed, logins: ['google', 'apple', 'email'] },
      { leagues: true, signIn: ['google', 'apple', 'email'] },
    )
    await userEvent.click(screen.getByRole('button', { name: 'Account: Quiz_Rory' }))
    expect(screen.getByText(/^You sign in with Google, Apple and email\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add / })).not.toBeInTheDocument()
  })

  it('says why a name was refused', async () => {
    open(signed, ON, { updateUsername: async () => ({ ok: false, reason: 'taken' }) })
    await userEvent.click(screen.getByRole('button', { name: 'Account: Quiz_Rory' }))
    const input = screen.getByRole('textbox', { name: 'Your name' })
    await userEvent.clear(input)
    await userEvent.type(input, 'Taken_One')
    await userEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone already has that name')
    expect(screen.getByLabelText('Header name')).toHaveTextContent('Quiz_Rory')
  })

  it('signs out only after confirming, to a page that says so', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const signOut = vi.fn(async () => {})
    const { progress } = defaultServices
    await progress.saveLeaguePlace({
      week: '2026-12-21',
      tier: 'bronze',
      username: 'Quiz_Rory',
      rank: 4,
    })
    open(signed, ON, { signOut })
    await userEvent.click(screen.getByRole('button', { name: 'Account: Quiz_Rory' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(screen.getByRole('heading', { name: 'Sign out?' })).toHaveFocus()
    expect(signOut).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(SIGNED_OUT_URL))
    expect(signOut).toHaveBeenCalledOnce()
    // Nothing with the player's name stays on a shared device.
    expect(await progress.getLeaguePlace()).toBeNull()
  })
})

describe('returnToFor', () => {
  it.each([
    ['/', 'home'],
    ['/unlimited', 'home'],
    ['/how-to-play', 'home'],
    ['/daily', 'daily'],
    ['/daily/2026-12-22/summary', 'daily'],
    ['/stats', 'stats'],
    ['/league', 'league'],
  ] as const)('%s → %s', (path, returnTo) => {
    expect(returnToFor(path)).toBe(returnTo)
  })
})
