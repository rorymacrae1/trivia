import { act, cleanup, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppContext, defaultServices } from '../hooks/useApp'

type Heard = (data: object, ok: boolean) => void

const slot = () => screen.queryByRole('complementary', { name: 'Advertisement' })
const script = () => document.querySelector<HTMLScriptElement>('script[src*="adsbygoogle"]')

/** A fresh copy of the module each time: what the player chose lives in it. */
async function open(rounds: number) {
  vi.resetModules()
  const { AdSlot } = await import('./AdSlot')
  const { AppContext: Context } = (await import('../hooks/useApp')) as {
    AppContext: typeof AppContext
  }
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { stats: () => Promise.resolve({ stats: { rounds } }) },
  )
  render(
    <StrictMode>
      <Context.Provider value={{ ...defaultServices, views }}>
        <AdSlot />
      </Context.Provider>
    </StrictMode>,
  )
  await act(async () => {})
}

/** Google's script arrives and reports what the player chose. */
function google(): (data: object) => void {
  let heard: Heard = () => {}
  window.__tcfapi = (_command, _version, done) => void (heard = done as Heard)
  for (const entry of window.googlefc?.callbackQueue ?? [])
    (entry as { CONSENT_API_READY?: () => void }).CONSENT_API_READY?.()
  return (data) => act(() => heard(data, true))
}

const chose = (yes: boolean) => ({
  gdprApplies: true,
  eventStatus: 'useractioncomplete',
  purpose: { consents: { 1: yes } },
})

beforeEach(() => {
  document.head.innerHTML =
    '<meta name="google-adsense-account" content="ca-pub-1"><meta name="tengle-ad-slot" content="1234567890">'
})
afterEach(() => {
  cleanup()
  document.head.innerHTML = ''
  delete window.adsbygoogle
  delete window.googlefc
  delete window.__tcfapi
})

describe('AdSlot (ADR-0039)', () => {
  it('loads nothing from Google while adverts are switched off', async () => {
    document.querySelector('meta[name="tengle-ad-slot"]')!.remove()
    await open(10)
    expect(script()).toBeNull()
    expect(slot()).toBeNull()
  })

  it('leaves players alone in their first rounds', async () => {
    await open(2)
    expect(script()).toBeNull()
    expect(slot()).toBeNull()
  })

  it('asks for one advert, only after the player agrees', async () => {
    await open(3)
    expect(script()).not.toBeNull()
    const say = google()
    say({ gdprApplies: true, eventStatus: 'cmpuishown', purpose: { consents: { 1: true } } })
    expect(slot()).toBeNull()
    expect(window.adsbygoogle).toBeUndefined()
    say(chose(true))
    expect(slot()).toBeInTheDocument()
    expect(window.adsbygoogle).toHaveLength(1)
  })

  it('shows none after a no, and takes it away when a yes is withdrawn', async () => {
    await open(3)
    const say = google()
    say(chose(false))
    expect(slot()).toBeNull()
    say(chose(true))
    expect(slot()).toBeInTheDocument()
    say(chose(false))
    expect(slot()).toBeNull()
  })

  it('shows one where the cookie rules do not apply', async () => {
    await open(3)
    google()({ gdprApplies: false })
    expect(slot()).toBeInTheDocument()
  })
})
