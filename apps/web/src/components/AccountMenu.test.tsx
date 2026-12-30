import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Features } from '@t10/contracts'
import type { AccountView } from '../data/views/types'
import { AccountContext } from '../hooks/useAccount'
import { AppContext, defaultServices } from '../hooks/useApp'
import { AccountMenu, returnToFor } from './AccountMenu'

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
})

function open(account: AccountView | null, features: Features | null = ON, over: object = {}) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    over,
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <MemoryRouter initialEntries={['/stats']}>
        <AccountContext.Provider value={{ account, features, setName: () => {} }}>
          <AccountMenu />
        </AccountContext.Provider>
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

const guest: AccountView = { kind: 'guest', name: 'BraveOtter42', streak: 0, logins: [] }
const signed: AccountView = { kind: 'registered', name: 'Quiz_Rory', streak: 3, logins: ['google'] }

describe('AccountMenu', () => {
  it('offers only Settings without sign-in on the server, or before the account loads', () => {
    open(guest, { leagues: false, signIn: [] })
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    cleanup()
    open(null)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument()
  })

  it('gives a guest Settings beside Sign in', () => {
    open(guest)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument()
  })

  it('offers a guest sign-in, coming back to the page they are on', async () => {
    const startSignIn = vi.fn(() => new Promise<string>(() => {}))
    open(guest, ON, { startSignIn })
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('heading', { name: 'Save your progress' })).toBeVisible()
    expect(screen.getByText(/monthly leagues/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(startSignIn).toHaveBeenCalledWith('google', 'stats', false)
  })

  it("makes a signed-in player's name the way into Settings", () => {
    open(signed)
    expect(screen.getByRole('link')).toHaveAccessibleName('Settings for Quiz_Rory')
    expect(screen.getByRole('link')).toHaveAttribute('href', '/settings')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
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
    ['/settings', 'settings'],
    ['/league', 'league'],
    ['/beat/2026-12-27/e34', 'challenge'],
  ] as const)('%s → %s', (path, returnTo) => {
    expect(returnToFor(path)).toBe(returnTo)
  })
})
