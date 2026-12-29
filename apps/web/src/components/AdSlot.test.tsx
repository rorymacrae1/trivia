import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppContext, defaultServices } from '../hooks/useApp'
import { adChoice } from '../lib/ads'
import { AdSlot } from './AdSlot'
import { AdSwitch } from './AdSwitch'

const slot = () => screen.queryByRole('complementary', { name: 'Advertisement' })
const question = () => screen.queryByRole('region', { name: 'Can we show you adverts?' })
const script = () => document.querySelector<HTMLScriptElement>('script[src*="adsbygoogle"]')
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

async function open(rounds: number) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { stats: () => Promise.resolve({ stats: { rounds } }) },
  )
  render(
    <StrictMode>
      <MemoryRouter>
        <AppContext.Provider value={{ ...defaultServices, views }}>
          <AdSlot />
          <AdSwitch />
        </AppContext.Provider>
      </MemoryRouter>
    </StrictMode>,
  )
  await act(async () => {})
}

beforeEach(() => {
  localStorage.clear()
  document.head.innerHTML =
    '<meta name="google-adsense-account" content="ca-pub-1"><meta name="tengle-ad-slot" content="1234567890">'
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  document.head.innerHTML = ''
  delete window.adsbygoogle
})

describe('AdSlot (ADR-0039)', () => {
  it('shows, asks and loads nothing while adverts are switched off, even after an old yes', async () => {
    adChoice.set('yes')
    document.querySelector('meta[name="tengle-ad-slot"]')!.remove()
    await open(10)
    expect([slot(), question(), script(), screen.queryByRole('checkbox')]).toEqual([
      null,
      null,
      null,
      null,
    ])
  })

  it('leaves players alone in their first rounds', async () => {
    await open(2)
    expect([slot(), question(), script()]).toEqual([null, null, null])
  })

  it('asks first, with nothing from Google until a yes', async () => {
    await open(3)
    expect(question()).toHaveTextContent('Ask a parent or guardian')
    expect(slot()).toBeNull()
    expect(script()).toBeNull()
    expect(window.adsbygoogle).toBeUndefined()
  })

  it('takes a no for good, until the player changes it', async () => {
    await open(3)
    press('No adverts')
    expect([slot(), question(), script()]).toEqual([null, null, null])
    cleanup()
    await open(3)
    expect([slot(), question(), script()]).toEqual([null, null, null])
  })

  it('asks for one advert, as one for a child, and stops when the yes is withdrawn', async () => {
    await open(3)
    press('Show adverts')
    expect(question()).toBeNull()
    expect(slot()!.querySelector('ins')).toHaveAttribute('data-tag-for-age-treatment', '1')
    expect(window.adsbygoogle).toHaveLength(1)
    expect(window.adsbygoogle!.requestNonPersonalizedAds).toBe(1)
    expect(script()).not.toBeNull()
    document.cookie = '__gads=x; path=/'
    fireEvent.click(screen.getByRole('checkbox', { name: /Show adverts/ }))
    expect(slot()).toBeNull()
    expect(document.cookie).not.toContain('__gads')
  })
})
