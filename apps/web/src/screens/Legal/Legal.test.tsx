import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { usageOn } from '../../lib/usage'
import { Privacy } from './Privacy'
import { Terms } from './Terms'

afterEach(cleanup)

const show = (page: React.ReactElement) => render(page, { wrapper: MemoryRouter })

describe('Privacy (ADR-0023 §5)', () => {
  it('covers what the server keeps, who gets it, for how long, and the rights', () => {
    show(<Privacy source="api" />)
    const text = screen.getByRole('article').textContent ?? ''
    for (const said of [
      'IP address',
      'guest account',
      'keep your email address',
      'Vercel',
      'Render',
      'Sentry',
      'Brevo',
      'Cloudflare',
      'A person checks them',
      '400 days',
      'You can object',
      'within one month',
      'within 30 days',
    ])
      expect(text).toContain(said)
    expect(screen.getByRole('link', { name: /Information Commissioner/ })).toHaveAttribute(
      'href',
      'https://ico.org.uk/make-a-complaint/',
    )
    for (const link of screen.getAllByRole('link', { name: 'Settings' }))
      expect(link).toHaveAttribute('href', '/settings')
    expect(screen.getAllByRole('link', { name: 'tengletrivia@gmail.com' })[0]).toHaveAttribute(
      'href',
      'mailto:tengletrivia@gmail.com',
    )
  })

  it('lets the player turn counting off, and remembers it (ADR-0034)', () => {
    show(<Privacy source="api" />)
    const box = screen.getByRole('checkbox', { name: 'Count my visits and what I use' })
    expect(box).toBeChecked()
    fireEvent.click(box)
    expect(box).not.toBeChecked()
    cleanup()
    show(<Privacy source="api" />)
    expect(screen.getByRole('checkbox', { name: /Count my visits/ })).not.toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: /Count my visits/ }))
    expect(usageOn()).toBe(true)
  })

  it('describes adverts only while they are switched on (ADR-0039)', () => {
    show(<Privacy source="api" />)
    expect(screen.getByRole('article')).toHaveTextContent("We don't show adverts")
    expect(screen.queryByRole('checkbox', { name: /Show adverts/ })).toBeNull()
    cleanup()
    document.head.innerHTML =
      '<meta name="google-adsense-account" content="ca-pub-1"><meta name="tengle-ad-slot" content="1234567890">'
    show(<Privacy source="api" />)
    const text = screen.getByRole('article').textContent ?? ''
    expect(text).not.toContain("We don't show adverts")
    expect(text).toContain('For adverts, we rely on your consent')
    expect(text).toContain('treat everyone as a child')
    expect(screen.getByRole('checkbox', { name: /Show adverts/ })).not.toBeChecked()
    document.head.innerHTML = ''
  })

  it('claims no accounts or server in a build that keeps everything on the device', () => {
    show(<Privacy source="local" />)
    const text = screen.getByRole('article').textContent ?? ''
    expect(text).toContain('stay in this browser')
    expect(text).toContain('Vercel')
    expect(text).not.toMatch(/guest account|Render|Brevo|Cloudflare|IP address|server logs/i)
  })
})

describe('Terms', () => {
  it('links to the privacy notice', () => {
    show(<Terms />)
    expect(screen.getByRole('link', { name: 'privacy notice' })).toHaveAttribute('href', '/privacy')
  })
})
