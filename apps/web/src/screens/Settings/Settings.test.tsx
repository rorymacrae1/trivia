import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Features } from '@t10/contracts'
import type { AccountView } from '../../data/views/types'
import { AccountContext } from '../../hooks/useAccount'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { cuesOn } from '../../lib/cues'
import { DELETED_URL } from '../../components/DeleteProgressDialog'
import { Settings, SIGNED_OUT_URL } from './Settings'

vi.mock('../../data/source', () => ({ DATA_SOURCE: 'api' }))

const ON: Features = { leagues: true, signIn: ['google'] }
const ALL: Features = { leagues: true, signIn: ['google', 'apple', 'email'] }
const none: AccountView = { kind: 'none', name: null, streak: 0, logins: [] }
const guest: AccountView = { kind: 'guest', name: 'BraveOtter42', streak: 0, logins: [] }
const signed: AccountView = { kind: 'registered', name: 'Quiz_Rory', streak: 3, logins: ['google'] }

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'vibrate')
})

function open(
  account: AccountView | null,
  features: Features | null = ON,
  over: object = {},
  failed = false,
) {
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { achievements: async () => null },
    over,
  )
  function Host() {
    const [state, setState] = useState(account)
    const setName = (name: string, league: 'main' | 'private') =>
      setState((a) => (a ? { ...a, [league === 'main' ? 'name' : 'privateName']: name } : a))
    return (
      <AccountContext.Provider value={{ account: state, failed, features, setName }}>
        <Settings />
        <output aria-label="Header name">{state?.name}</output>
      </AccountContext.Provider>
    )
  }
  render(
    <AppContext.Provider value={{ ...defaultServices, views }}>
      <MemoryRouter initialEntries={['/settings']}>
        <Host />
      </MemoryRouter>
    </AppContext.Provider>,
  )
}

function stubAssign() {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  return assign
}

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog'))

const place = { week: '2026-12-21', tier: 'bronze', username: 'Quiz_Rory', rank: 4 } as const

describe('Settings', () => {
  it('has help, contact and the legal pages for everyone', () => {
    open(null, null)
    for (const [name, href] of [
      ['How to play', '/how-to-play'],
      ['Common questions', '/faqs'],
      ['Report a problem', '/report'],
      ['Privacy notice', '/privacy'],
      ['Terms of use', '/terms'],
      [/^Contact us/, 'mailto:tengletrivia@gmail.com'],
    ] as const)
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
    expect(screen.getByRole('checkbox', { name: /Count my visits/ })).toBeInTheDocument()
  })

  it('offers sound alone on iPhone, and says silent mode mutes it', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone)')
    open(guest)
    expect(screen.getByRole('checkbox', { name: 'Sound' })).toBeInTheDocument()
    expect(screen.getByText(/silent mode/)).toBeInTheDocument()
  })

  it('turns sound and vibration on and remembers it', async () => {
    Object.defineProperty(navigator, 'vibrate', { value: vi.fn(), configurable: true })
    open(guest)
    const box = screen.getByRole('checkbox', { name: 'Sound and vibration' })
    expect(box).not.toBeChecked()
    expect(screen.queryByText(/silent mode/)).not.toBeInTheDocument()
    await userEvent.click(box)
    expect(box).toBeChecked()
    expect(cuesOn()).toBe(true)
    await waitFor(async () =>
      expect((await defaultServices.progress.loadSettings()).cues).toBe(true),
    )
    await userEvent.click(box)
  })

  it('offers a guest sign-in that comes back here', async () => {
    const startSignIn = vi.fn(() => new Promise<string>(() => {}))
    open(guest, ON, { startSignIn })
    await click('Continue with Google')
    expect(startSignIn).toHaveBeenCalledWith('google', 'settings', false)
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('says so when the account cannot be loaded', () => {
    open(null, null)
    expect(screen.queryByText(/can't be loaded/)).not.toBeInTheDocument()
    cleanup()
    open(null, null, {}, true)
    expect(screen.getByText(/Your account can't be loaded right now/)).toBeInTheDocument()
  })

  it('shows the latest achievements with the account (ADR-0045)', async () => {
    const achievements = async () => ({
      earned: [{ id: 'high-five', earnedAt: 1, seen: true }],
      progress: {},
      medals: [],
    })
    open(signed, ON, { achievements })
    const account = within(screen.getByRole('region', { name: 'Account' }))
    expect(await account.findByRole('link', { name: /High five/ })).toHaveAttribute(
      'href',
      '/achievements#high-five',
    )
  })

  it('gives someone who has not played nothing to delete', () => {
    open(none)
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Played before?' })).toBeInTheDocument()
  })

  it('has a name for the main league and one for private leagues (ADR-0042)', async () => {
    const shuffleName = vi.fn(async () => ({ ok: true as const, name: 'LuckyYak77' }))
    open({ ...signed, privateName: 'Rory' }, ON, { shuffleName })
    const inPrivate = within(screen.getByRole('group', { name: 'Name in private leagues' }))
    expect(inPrivate.getByRole('status')).toHaveTextContent('Rory')
    const inMain = within(screen.getByRole('group', { name: 'Name in the main league' }))
    await userEvent.click(inMain.getByRole('button', { name: 'Shuffle name' }))
    await vi.waitFor(() => expect(inMain.getByRole('status')).toHaveTextContent('LuckyYak77'))
    expect(inPrivate.getByRole('status')).toHaveTextContent('Rory')
    expect(shuffleName).toHaveBeenCalledWith('main')
  })

  it('shows the signed-in name and shuffles it everywhere, with nothing to type in until asked', async () => {
    const shuffleName = vi.fn(async () => ({ ok: true as const, name: 'LuckyYak77' }))
    open(signed, ON, { shuffleName })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await click('Shuffle name')
    await waitFor(() =>
      expect(screen.getByLabelText('Header name')).toHaveTextContent('LuckyYak77'),
    )
    expect(shuffleName).toHaveBeenCalledOnce()
  })

  it('says how the player signs in, and adds only the ways they lack', async () => {
    const startSignIn = vi.fn(() => new Promise<string>(() => {}))
    open(signed, ALL, { startSignIn })
    expect(screen.getByText(/^You sign in with Google\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add Google' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add email' })).toBeInTheDocument()
    await click('Add Apple')
    expect(startSignIn).toHaveBeenCalledWith('apple', 'settings', true)
  })

  it('offers nothing to add once every way is there', () => {
    open({ ...signed, logins: ['google', 'apple', 'email'] }, ALL)
    expect(screen.getByText(/^You sign in with Google, Apple and email\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add / })).not.toBeInTheDocument()
  })

  it('signs out only after confirming, to a page that says so', async () => {
    const assign = stubAssign()
    const signOut = vi.fn(async () => {})
    const { progress } = defaultServices
    await progress.saveLeaguePlace(place)
    await progress.saveSettings({ ...(await progress.loadSettings()), reminderHour: 18 })
    open(signed, ON, { signOut })
    await click('Sign out')
    expect(signOut).not.toHaveBeenCalled()
    await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
    await click('Sign out')
    await userEvent.click(dialog().getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(SIGNED_OUT_URL))
    expect(signOut).toHaveBeenCalledOnce()
    // Nothing of the player's stays on a shared device.
    expect(await progress.getLeaguePlace()).toBeNull()
    expect((await progress.loadSettings()).reminderHour).toBeNull()
  })

  it('leaves leagues only after confirming, and offers it only to players in them', async () => {
    const { progress } = defaultServices
    await progress.saveLeaguePlace(place)
    const leaveLeague = vi.fn(async () => {})
    const week = {
      firstDate: '2026-12-28',
      lastDate: '2027-01-03',
      endsAt: '2027-01-04T00:00:00.000Z',
    }
    const league = vi.fn(async () => ({
      status: 'waiting',
      reason: 'play',
      tier: 'gold',
      week,
      lastWeek: null,
    }))
    open(signed, ON, { league, leaveLeague })
    await userEvent.click(await screen.findByRole('button', { name: 'Leave leagues' }))
    expect(dialog().getByText(/your league results are deleted/)).toBeInTheDocument()
    expect(leaveLeague).not.toHaveBeenCalled()
    await userEvent.click(dialog().getByRole('button', { name: 'Leave' }))
    expect(await screen.findByText("You've left leagues.")).toBeInTheDocument()
    expect(leaveLeague).toHaveBeenCalledOnce()
    expect(await progress.getLeaguePlace()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Leave leagues' })).not.toBeInTheDocument()
    cleanup()

    const outside = vi.fn(async () => ({ status: 'not-joined', username: 'Quiz_Rory' }))
    open(signed, ON, { league: outside })
    await waitFor(() => expect(outside).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Leave leagues' })).not.toBeInTheDocument()
  })

  it('deletes the account only after confirming, and forgets the reminder and league place', async () => {
    const assign = stubAssign()
    const resetProgress = vi.fn(async () => {})
    const { progress } = defaultServices
    await progress.saveLeaguePlace(place)
    await progress.saveSettings({ ...(await progress.loadSettings()), reminderHour: 18 })
    open(signed, ON, { resetProgress })
    await click('Delete account')
    expect(dialog().getByText(/league place and account\. It can't be undone/)).toBeInTheDocument()
    expect(resetProgress).not.toHaveBeenCalled()
    await userEvent.click(dialog().getByRole('button', { name: 'Delete everything' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(DELETED_URL))
    expect(resetProgress).toHaveBeenCalledOnce()
    expect(await progress.getLeaguePlace()).toBeNull()
    expect((await progress.loadSettings()).reminderHour).toBeNull()
  })

  it('says so when deleting fails, and changes nothing', async () => {
    const assign = stubAssign()
    const resetProgress = vi.fn(async () => {
      throw new Error('offline')
    })
    open(guest, ON, { resetProgress })
    await click('Delete my progress')
    await userEvent.click(dialog().getByRole('button', { name: 'Delete everything' }))
    expect(await dialog().findByRole('alert')).toHaveTextContent("Couldn't delete it")
    expect(assign).not.toHaveBeenCalled()
  })
})
