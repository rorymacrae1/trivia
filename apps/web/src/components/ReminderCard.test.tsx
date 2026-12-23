import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Features } from '@t10/contracts'
import { LocalProgressRepository } from '../data/repositories/local'
import type { AppServices } from '../hooks/useApp'
import { AppContext } from '../hooks/useApp'
import { AccountContext } from '../hooks/useAccount'
import { ReminderCard } from './ReminderCard'

const KEY = 'BElonGPublicKey_' // any base64url text (length not 1 mod 4)
const ON: Features = { leagues: false, signIn: [], reminderKey: KEY }

const progress = new LocalProgressRepository()
const saveReminder = vi.fn(async () => {})
const removeReminder = vi.fn(async () => {})

function open(features: Features | null = ON) {
  const services = {
    progress,
    views: { saveReminder, removeReminder },
    clock: { now: () => 0 },
  } as unknown as AppServices
  render(
    <AppContext.Provider value={services}>
      <AccountContext.Provider value={{ account: null, features, setName: () => {} }}>
        <ReminderCard />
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
    expect(screen.getByText(/add Top 10 Trivia to your Home Screen first/)).toBeInTheDocument()
    ua.mockRestore()
  })
})
