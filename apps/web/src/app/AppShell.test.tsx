import { act, cleanup, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Features } from '@t10/contracts'
import { AppContext, defaultServices } from '../hooks/useApp'
import { AppShell } from './AppShell'

// An API build: the server decides whether League is in the bar.
vi.mock('../data/source', () => ({ DATA_SOURCE: 'api' }))

afterEach(cleanup)

function open(features: Promise<Features>, path = '/') {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    {
      features: () => features,
      account: async () => ({
        kind: 'guest' as const,
        name: 'BraveOtter42',
        streak: 0,
        logins: [],
      }),
    },
  )
  const router = createMemoryRouter(
    [{ element: <AppShell />, children: [{ path: '*', element: <p>Page</p> }] }],
    { initialEntries: [path] },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <RouterProvider router={router} />
    </AppContext.Provider>,
  )
  return within(screen.getByRole('navigation', { name: 'Main' }))
}

describe('AppShell (ADR-0019, amendment 2026-12-22)', () => {
  it("keeps League's place hidden until the server answers, then shows it", async () => {
    let answer: (f: Features) => void = () => {}
    const nav = open(new Promise((r) => (answer = r)))
    expect(nav.queryByRole('link', { name: 'League' })).not.toBeInTheDocument()
    expect(nav.getByText('League').closest('li')).toHaveAttribute('aria-hidden', 'true')
    await act(async () => answer({ leagues: true, signIn: ['google'] }))
    expect(nav.getByRole('link', { name: 'League' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('drops the place when leagues are off', async () => {
    const nav = open(Promise.resolve({ leagues: false, signIn: [] }))
    await act(async () => {})
    expect(nav.queryByText('League')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
  })

  it('links to reporting a problem, the privacy notice and the terms on every page', async () => {
    open(Promise.resolve({ leagues: false, signIn: [] }), '/stats')
    await act(async () => {})
    const footer = within(screen.getByRole('contentinfo'))
    expect(footer.getByRole('link', { name: 'Report a problem' })).toHaveAttribute(
      'href',
      '/report',
    )
    expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
    expect(footer.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
  })

  it('says how sign-in went on whichever page the browser lands on', async () => {
    open(Promise.resolve({ leagues: true, signIn: ['google'] }), '/daily?signin=linked')
    expect(await screen.findByRole('status')).toHaveTextContent("You're signed in.")
  })
})
