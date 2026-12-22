import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { AppContext, defaultServices } from '../hooks/useApp'
import { SignInButton } from './SignInButton'

afterEach(cleanup)

describe('SignInButton', () => {
  it('is usable again when the browser restores the page after Back from Google', async () => {
    // Never resolves: the page is "leaving" and stays so, like a page the browser keeps in its cache.
    const views = Object.assign(
      Object.create(defaultServices.views) as typeof defaultServices.views,
      { startSignIn: () => new Promise<string>(() => {}) },
    )
    render(
      <AppContext.Provider value={{ ...defaultServices, views }}>
        <SignInButton method="google" returnTo="league" />
      </AppContext.Provider>,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(screen.getByRole('button', { name: 'Opening Google…' })).toBeDisabled()

    // A normal pageshow (not from the cache) changes nothing.
    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    })
    expect(screen.getByRole('button', { name: 'Opening Google…' })).toBeDisabled()

    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    })
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled()
  })
})
