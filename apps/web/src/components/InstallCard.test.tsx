import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StatsView } from '../data/views/types'
import { AccountContext } from '../hooks/useAccount'
import { AppContext, defaultServices } from '../hooks/useApp'
import { watchInstall } from '../lib/install'
import { InstallCard } from './InstallCard'

const NOW = Date.parse('2026-12-23T10:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

watchInstall()

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  window.dispatchEvent(new Event('appinstalled'))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function open({ rounds = 1, now = NOW, reminders = false } = {}) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { stats: async () => ({ stats: { rounds } }) as StatsView },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views, clock: { now: () => now } }}>
      <AccountContext.Provider
        value={{
          account: null,
          features: { leagues: false, signIn: [], reminderKey: reminders ? 'key' : null },
          setName: () => {},
        }}
      >
        <InstallCard />
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
  await act(async () => {
    await vi.dynamicImportSettled()
  })
}

function offerPrompt(outcome: 'accepted' | 'dismissed') {
  const prompt = vi.fn(async () => ({ outcome }))
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
  act(() => void window.dispatchEvent(event))
  return { prompt, event }
}

const onIphone = () => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE)

describe('InstallCard (ADR-0013 §1)', () => {
  it('opens the browser’s own prompt, and goes once the app is installed', async () => {
    const { prompt, event } = offerPrompt('accepted')
    expect(event.defaultPrevented).toBe(true)
    await open()
    await userEvent.click(await screen.findByRole('button', { name: 'Install app' }))
    expect(prompt).toHaveBeenCalledOnce()
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })

  it('shows the steps on an iPhone, which has no prompt to open', async () => {
    onIphone()
    await open()
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument()
  })

  it.each<[string, () => void, number]>([
    ['before a first round', onIphone, 0],
    ['in a browser that can’t install it', () => {}, 5],
    [
      'inside the installed app',
      () => {
        onIphone()
        vi.stubGlobal('matchMedia', (q: string) => ({ matches: /standalone/.test(q) }))
      },
      5,
    ],
  ])('shows nothing %s', async (_, arrange, rounds) => {
    arrange()
    await open({ rounds })
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })

  it('stays away for 7 days after "Not now"', async () => {
    onIphone()
    await open()
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    cleanup()
    await open({ now: NOW + 6 * DAY })
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    cleanup()
    await open({ now: NOW + 7 * DAY })
    expect(await screen.findByRole('heading')).toBeInTheDocument()
  })

  it('counts closing the browser’s prompt as "Not now"', async () => {
    offerPrompt('dismissed')
    await open()
    await userEvent.click(await screen.findByRole('button', { name: 'Install app' }))
    cleanup()
    offerPrompt('accepted')
    await open({ now: NOW + DAY })
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })

  it('offers the daily reminder as the reason to install, where the server sends them', async () => {
    onIphone()
    await open({ reminders: true })
    expect(
      await screen.findByRole('heading', { name: 'Get a daily reminder from Tengle' }),
    ).toBeInTheDocument()
  })
})
