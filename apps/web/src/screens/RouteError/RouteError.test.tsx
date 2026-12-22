import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isStaleChunkError, RouteError } from './RouteError'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  // The component logs the cause; keep the test output clean.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

function Shell() {
  return (
    <div>
      <nav aria-label="Main">shell</nav>
      <Outlet />
    </div>
  )
}

function open(boom: () => never) {
  function Boom(): never {
    return boom()
  }
  const router = createMemoryRouter([
    {
      element: <Shell />,
      children: [{ errorElement: <RouteError />, children: [{ path: '/', element: <Boom /> }] }],
    },
  ])
  render(<RouterProvider router={router} />)
}

describe('RouteError', () => {
  it('replaces the router developer page with a plain message and a way out', () => {
    open(() => {
      throw new Error('render failed')
    })
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.queryByText(/Hey developer/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
    expect(document.title).toContain('Something went wrong')
    // The shell around it stays, so the player can still navigate.
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('says a new version is ready when a chunk is gone after a deploy, and reloads on request', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    open(() => {
      throw new TypeError('Failed to fetch dynamically imported module: /assets/Stats-abc.js')
    })
    expect(screen.getByRole('heading', { name: 'A new version is ready' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledOnce()
  })
})

describe('isStaleChunkError', () => {
  it.each([
    ['Failed to fetch dynamically imported module: /assets/a.js', true],
    ['error loading dynamically imported module', true],
    ['Importing a module script failed.', true],
    ['Cannot read properties of undefined', false],
  ])('%s → %s', (message, expected) => {
    expect(isStaleChunkError(new TypeError(message))).toBe(expected)
  })

  it('is false for anything that is not an Error', () => {
    expect(isStaleChunkError('dynamically imported module')).toBe(false)
    expect(isStaleChunkError(null)).toBe(false)
  })
})
