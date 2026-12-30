import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignInMethod } from '@t10/contracts'
import { AccountContext } from '../hooks/useAccount'
import { AppContext, defaultServices } from '../hooks/useApp'
import { SignInOptions } from './SignInOptions'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(
  over: object = {},
  signIn: SignInMethod[] = ['google', 'apple', 'email'],
  link = false,
) {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    over,
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <AccountContext.Provider
        value={{ account: null, features: { leagues: true, signIn }, setName: () => {} }}
      >
        <SignInOptions returnTo="daily" link={link} />
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
  return { assign, user: userEvent.setup() }
}

const press = (name: string) => screen.getByRole('button', { name })

describe('SignInOptions (ADR-0022)', () => {
  it('offers what the server has, in its order', () => {
    open({}, ['email', 'apple'])
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Continue with email',
      'Continue with Apple',
    ])
  })

  it('shows Apple and email as coming later until the server has them, but not among ways to add', () => {
    open({}, ['google'])
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Continue with Google',
      'Apple coming later',
      'Email coming later',
    ])
    expect(press('Email coming later')).toBeDisabled()
    cleanup()
    open({}, ['google', 'email'])
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Continue with Google',
      'Continue with email',
      'Apple coming later',
    ])
    expect(press('Apple coming later')).toBeDisabled()
    cleanup()
    open({}, ['google'], true)
    expect(screen.queryByRole('button', { name: /coming later/ })).not.toBeInTheDocument()
    cleanup()
    open({}, [])
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('signs in by email without leaving the page', async () => {
    const sendEmailCode = vi.fn(async () => ({ ok: true }))
    const verifyEmailCode = vi.fn(async () => ({ ok: true, location: '/daily?signin=linked' }))
    const { assign, user } = open({ sendEmailCode, verifyEmailCode })
    await user.click(press('Continue with email'))
    const email = screen.getByRole('textbox', { name: 'Your email' })
    expect(email).toHaveFocus()
    await user.type(email, 'ada@example{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an email address')
    expect(sendEmailCode).not.toHaveBeenCalled()
    await user.type(email, '.com{Enter}')
    const code = await screen.findByRole('textbox', { name: 'Code' })
    expect(sendEmailCode).toHaveBeenCalledWith('ada@example.com')
    expect(code).toHaveFocus()
    expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    expect(code).toHaveAccessibleDescription(/sent a 6-digit code to ada@example\.com/)
    await user.type(code, '123{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the 6 digits')
    await user.clear(code)
    await user.click(code)
    await user.paste(' 123 456 ')
    await user.click(press('Sign in'))
    expect(verifyEmailCode).toHaveBeenCalledWith('123456', 'daily', false)
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/daily?signin=linked'))
  })

  it('says what went wrong with a code, and sends another', async () => {
    const sendEmailCode = vi.fn(async () => ({ ok: true }))
    const verifyEmailCode = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, reason: 'wrong' })
      .mockResolvedValueOnce({ ok: false, reason: 'expired' })
      .mockRejectedValueOnce(new Error('offline'))
    const { assign, user } = open({ sendEmailCode, verifyEmailCode }, ['email'], true)
    await user.click(press('Add email'))
    await user.type(screen.getByRole('textbox'), 'ada@example.com{Enter}')
    await user.type(await screen.findByRole('textbox', { name: 'Code' }), '111111{Enter}')
    expect(await screen.findByText("That code isn't right. Check it and try again.")).toBeVisible()
    expect(verifyEmailCode).toHaveBeenCalledWith('111111', 'daily', true)
    await user.click(press('Add email'))
    expect(await screen.findByText('That code no longer works. Send a new one.')).toBeVisible()
    await user.click(press('Send a new code'))
    expect(await screen.findByText('We sent a new code.')).toBeVisible()
    expect(sendEmailCode).toHaveBeenCalledTimes(2)
    const code = screen.getByRole('textbox', { name: 'Code' })
    expect(code).toHaveValue('')
    await user.type(code, '222222{Enter}')
    expect(await screen.findByText(/^That didn't work just now/)).toBeVisible()
    expect(assign).not.toHaveBeenCalled()
  })

  it('goes back to another address, then to the other ways', async () => {
    const { user } = open({ sendEmailCode: async () => ({ ok: true }) })
    await user.click(press('Continue with email'))
    await user.type(screen.getByRole('textbox'), 'ada@example.com{Enter}')
    await user.click(await screen.findByRole('button', { name: 'Use a different email' }))
    expect(screen.getByRole('textbox', { name: 'Your email' })).toHaveValue('ada@example.com')
    await user.click(press('Back'))
    expect(press('Continue with Google')).toBeInTheDocument()
  })

  it('shows it is working, and takes no second press, while the code is sent', async () => {
    let answer: (result: { ok: true }) => void = () => {}
    const sendEmailCode = vi.fn(() => new Promise<{ ok: true }>((done) => (answer = done)))
    const { user } = open({ sendEmailCode })
    await user.click(press('Continue with email'))
    await user.type(screen.getByRole('textbox'), 'ada@example.com{Enter}')
    const sending = press('Sending…')
    expect(sending).toBeDisabled()
    expect(sending).toHaveAttribute('aria-busy', 'true')
    await user.click(sending)
    expect(sendEmailCode).toHaveBeenCalledTimes(1)
    answer({ ok: true })
    expect(await screen.findByRole('textbox', { name: 'Code' })).toBeInTheDocument()
    expect(press('Sign in')).toBeEnabled()
    await user.click(press('Send a new code'))
    expect(press('Sending…')).toBeDisabled()
    expect(press('Sign in')).toBeDisabled()
  })

  it('says when too many codes were asked for', async () => {
    const { user } = open({ sendEmailCode: async () => ({ ok: false, reason: 'busy' }) })
    await user.click(press('Continue with email'))
    await user.type(screen.getByRole('textbox'), 'ada@example.com{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries')
  })
})
