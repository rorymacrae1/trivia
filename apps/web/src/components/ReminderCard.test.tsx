import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Features } from '@t10/contracts'
import { LocalProgressRepository } from '../data/repositories/local'
import { ApiError } from '../data/api/client'
import type { AccountView } from '../data/views/types'
import type { AppServices } from '../hooks/useApp'
import { AppContext } from '../hooks/useApp'
import { AccountContext } from '../hooks/useAccount'
import { ReminderCard } from './ReminderCard'

const KEY = 'BElonGPublicKey_' // any base64url text (length not 1 mod 4)
const ON: Features = { leagues: false, signIn: [], reminderKey: KEY }

const progress = new LocalProgressRepository()
const saveReminder = vi.fn(async () => {})
const removeReminder = vi.fn(async () => {})

/** 08:30 in London. */
const NOW = Date.parse('2026-12-09T08:30:00Z')

function open(
  features: Features | null = ON,
  {
    account = null,
    explain = false,
    offer = false,
    now = NOW,
  }: { account?: AccountView | null; explain?: boolean; offer?: boolean; now?: number } = {},
) {
  const services = {
    progress,
    views: { saveReminder, removeReminder },
    clock: { now: () => now },
  } as unknown as AppServices
  render(
    <AppContext.Provider value={services}>
      <AccountContext.Provider value={{ account, features, setName: () => {} }}>
        <ReminderCard explain={explain} offer={offer} />
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
}

/** A browser with web push: the service worker, push manager and notifications, all faked. */
function fakePush(permission: NotificationPermission = 'granted') {
  let sub: { endpoint: string; toJSON: () => object; unsubscribe: () => Promise<boolean> } | null =
    null
  const pushManager = {
    getSubscription: async () => sub,
    subscribe: vi.fn(async () => {
      sub = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        toJSON: () => ({
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
          keys: { p256dh: 'p', auth: 'a' },
        }),
        unsubscribe: async () => {
          sub = null
          return true
        },
      }
      return sub
    }),
  }
  const reg = { pushManager }
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: async () => reg,
      ready: Promise.resolve(reg),
      getRegistration: async () => reg,
    },
  })
  Object.defineProperty(window, 'PushManager', {
    configurable: true,
    value: function PushManager() {},
  })
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: { requestPermission: async () => permission },
  })
  return pushManager
}

function noPush() {
  for (const [o, k] of [
    [navigator, 'serviceWorker'],
    [window, 'PushManager'],
    [window, 'Notification'],
  ] as const)
    Reflect.deleteProperty(o, k)
}

describe('ReminderCard (ADR-0028)', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => {
    cleanup()
    noPush()
    vi.clearAllMocks()
  })

  it('shows nothing while the server has reminders off', () => {
    fakePush()
    open({ leagues: false, signIn: [], reminderKey: null })
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('turns on at the chosen UK hour, remembers it, and turns off', async () => {
    const push = fakePush()
    open()
    expect(await screen.findByRole('heading', { name: 'Get a daily reminder' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Time (UK)'), { target: { value: '19' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remind me' }))
    expect(
      await screen.findByRole('heading', { name: 'Daily reminder at 19:00' }),
    ).toBeInTheDocument()
    expect(push.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
    expect(saveReminder).toHaveBeenCalledWith(
      { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } },
      19,
    )
    expect((await progress.loadSettings()).reminderHour).toBe(19)

    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(await screen.findByText('Reminders are off.')).toBeInTheDocument()
    expect(removeReminder).toHaveBeenCalledWith('https://fcm.googleapis.com/fcm/send/abc')
    expect((await progress.loadSettings()).reminderHour).toBeNull()
  })

  it('says how to allow notifications when they are blocked, and saves nothing', async () => {
    fakePush('denied')
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Remind me' }))
    expect(await screen.findByText(/Notifications are blocked/)).toBeInTheDocument()
    expect(saveReminder).not.toHaveBeenCalled()
  })

  it('on an iPhone browser without push, says to add it to the Home Screen first', () => {
    noPush()
    const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone)')
    open()
    expect(screen.getByText(/add Tengle to your Home Screen first/)).toBeInTheDocument()
    ua.mockRestore()
  })

  /** A reminder already on in this browser. */
  async function alreadyOn() {
    const push = fakePush()
    await push.subscribe()
    await progress.saveSettings({ ...(await progress.loadSettings()), reminderHour: 19 })
    return push
  }
  const refused = (status: number, type: string) =>
    new ApiError(status, { type, title: type, status } as ConstructorParameters<typeof ApiError>[1])

  it('says reminders start tomorrow when the chosen hour has begun', async () => {
    fakePush()
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Remind me' }))
    expect(await screen.findByText(/Reminders start tomorrow/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Time (UK)'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change time' }))
    expect(await screen.findByText(/We'll remind you/)).toBeInTheDocument()
  })

  it('saves a reminder that is on again, so it follows whoever is signed in now', async () => {
    await alreadyOn()
    open()
    expect(await screen.findByRole('heading', { name: 'Daily reminder at 19:00' })).toBeVisible()
    await waitFor(() => expect(saveReminder).toHaveBeenCalledWith(expect.anything(), 19))
  })

  it('turns itself off when whoever set it is gone, but not when the server is out of reach', async () => {
    const push = await alreadyOn()
    saveReminder.mockRejectedValueOnce(refused(503, 'service_unavailable'))
    open()
    await waitFor(() => expect(saveReminder).toHaveBeenCalledOnce())
    expect(await screen.findByRole('heading', { name: 'Daily reminder at 19:00' })).toBeVisible()
    cleanup()
    saveReminder.mockRejectedValueOnce(refused(401, 'no_session'))
    open()
    expect(await screen.findByRole('heading', { name: 'Get a daily reminder' })).toBeVisible()
    expect(await push.getSubscription()).toBeNull()
    expect((await progress.loadSettings()).reminderHour).toBeNull()
  })

  it('in Settings, says why there is nothing to turn on', async () => {
    fakePush()
    const none: AccountView = { kind: 'none', name: null, streak: 0, logins: [] }
    open(ON, { account: none, explain: true })
    expect(screen.getByText(/Play a round first/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    noPush()
    open(ON, { explain: true })
    expect(screen.getByText(/This browser can't show reminders/)).toBeInTheDocument()
    cleanup()
    open()
    expect(screen.queryByText(/This browser/)).toBeNull()
  })

  it('knows an iPad, which calls itself a Mac, and tells guests how to keep their streak', () => {
    noPush()
    const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh)')
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
    open({ ...ON, signIn: ['google'] })
    expect(screen.getByText(/To keep your streak, sign in here, then there/)).toBeInTheDocument()
    Reflect.deleteProperty(navigator, 'maxTouchPoints')
    ua.mockRestore()
  })
})

describe('ReminderCard as an offer, after a round (ADR-0028 §11)', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => {
    cleanup()
    noPush()
    vi.clearAllMocks()
  })

  const heading = () => screen.queryByRole('heading')

  it('asks, confirms the choice, then is gone the next time', async () => {
    fakePush()
    open(ON, { offer: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Remind me' }))
    expect(await screen.findByText(/^Saved\./)).toBeInTheDocument()
    cleanup()
    open(ON, { offer: true })
    await waitFor(() => expect(saveReminder).toHaveBeenCalledTimes(2))
    expect(heading()).toBeNull()
  })

  it('stays away for 7 days after "Not now"', async () => {
    fakePush()
    open(ON, { offer: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(heading()).toBeNull())
    const day = 24 * 60 * 60 * 1000
    cleanup()
    open(ON, { offer: true, now: NOW + 6 * day })
    await new Promise((r) => setTimeout(r, 20))
    expect(heading()).toBeNull()
    cleanup()
    open(ON, { offer: true, now: NOW + 7 * day })
    expect(await screen.findByRole('heading')).toBeInTheDocument()
  })

  it('does not nag once notifications are blocked', async () => {
    fakePush()
    Object.assign(window.Notification, { permission: 'denied' })
    open(ON, { offer: true })
    await new Promise((r) => setTimeout(r, 20))
    expect(heading()).toBeNull()
  })

  it('leaves iPhone in Safari to the Home Screen card', async () => {
    noPush()
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone)')
    open(ON, { offer: true })
    await new Promise((r) => setTimeout(r, 20))
    expect(heading()).toBeNull()
    vi.restoreAllMocks()
  })
})
