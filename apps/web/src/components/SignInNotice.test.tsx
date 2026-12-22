import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { SignInNotice } from './SignInNotice'

afterEach(cleanup)

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <SignInNotice />
    </MemoryRouter>,
  )

describe('SignInNotice (ADR-0019 §2)', () => {
  it.each([
    ['?signin=linked', /You're signed in\. Your rounds/],
    ['?signin=existing', /Rounds played here as a guest weren't added/],
    ['?signin=added', /You can use it to sign in to this account/],
    ['?signin=taken', /already belongs to another account/],
    ['?signin=already', /already has a sign-in of that kind/],
    ['?signin=cancelled', /Sign-in was cancelled/],
    ['?signin=busy', /Lots of people are signing in/],
    ['?signin=failed', /Sign-in didn't work/],
    ['?account=signed-out', /You're signed out\. Sign in again/],
  ])('says what happened (%s)', (query, text) => {
    at(`/daily${query}`)
    expect(screen.getByRole('status')).toHaveTextContent(text)
  })

  it.each(['', '?signin=<b>', '?account=other'])('shows nothing for "%s"', (query) => {
    at(`/${query}`)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
