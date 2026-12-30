import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PrivateLeague as League } from '@t10/contracts'
import type { PlayerViews } from '../../data/views/types'
import { AccountContext } from '../../hooks/useAccount'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { League as MainLeague } from '../League/League'
import { LeagueInvite } from '../LeagueInvite/LeagueInvite'
import { PrivateLeagues } from '../PrivateLeagues/PrivateLeagues'
import { PrivateLeague } from './PrivateLeague'

const NOW = Date.UTC(2026, 11, 23, 12)
const ID = '019b0000-0000-7000-8000-000000000001'
const row = (rank: number, username: string, value: number, you = false) => ({
  rank,
  username,
  avatarId: 'default',
  value,
  daysPlayed: 2,
  you,
})
const league = (over: Partial<League> = {}): League => ({
  id: ID,
  name: 'Happy Otters',
  week: { firstDate: '2026-12-21', lastDate: '2026-12-27', endsAt: '2026-12-28T00:00:00.000Z' },
  boards: {
    season: [row(1, 'Ann', 50, true), row(2, 'Bob', 40)],
    today: [row(1, 'Bob', 20), row(2, 'Ann', 10, true)],
    allTime: [row(1, 'Ann', 50, true), row(2, 'Bob', 40)],
    average: [row(1, 'Ann', 25, true), row(2, 'Bob', 20)],
  },
  organiser: { code: 'BCDF2346', members: [{ memberId: 'm-bob', username: 'Bob' }] },
  ...over,
})

function open(
  path: string,
  over: Partial<PlayerViews>,
  kind: 'guest' | 'registered' = 'registered',
) {
  const views = Object.assign(Object.create(defaultServices.views) as PlayerViews, over)
  const router = createMemoryRouter(
    [
      { path: '/league', element: <MainLeague /> },
      { path: '/league/private', element: <PrivateLeagues /> },
      { path: '/league/private/:leagueId', element: <PrivateLeague /> },
      { path: '/league/invite', element: <LeagueInvite /> },
    ],
    { initialEntries: [path] },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views, clock: { now: () => NOW } }}>
      <AccountContext.Provider
        value={{
          account: { kind, name: 'Ann', privateName: 'Annie', streak: 0, logins: [] },
          features: { leagues: true, signIn: ['google'] },
          setName: () => {},
        }}
      >
        <RouterProvider router={router} />
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
  return router
}

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
})
beforeEach(() => window.localStorage.clear())
afterEach(cleanup)

it('is one table over four periods, and says nothing of moving up or down', async () => {
  open(`/league/private/${ID}`, { privateLeague: async () => league() })
  expect(await screen.findByRole('heading', { level: 1, name: 'Happy Otters' })).toBeVisible()
  expect(screen.getByText('Private league · 2 players · 4 days left')).toBeVisible()
  expect(screen.getByText(/Players here see you as Annie/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Change your name' })).toHaveAttribute(
    'href',
    '/settings',
  )
  const first = () => within(screen.getByRole('table')).getAllByRole('row')[1]
  expect(first()).toHaveTextContent('Ann (you)')
  await userEvent.click(screen.getByRole('radio', { name: 'Today' }))
  expect(first()).toHaveTextContent('Bob')
  await userEvent.click(screen.getByRole('radio', { name: 'Average per day' }))
  expect(first()).toHaveTextContent('25.0')
  expect(screen.queryByText(/going up|moves up|Bronze/)).toBeNull()
  expect(screen.queryByRole('radio', { name: 'Easy' })).toBeNull()
})

it('shows the medals a player chose beside their name, and skips one it does not know', async () => {
  const ann = {
    ...row(1, 'Ann', 50, true),
    medals: [
      { id: 'film', tier: 'gold' },
      { id: 'juggling', tier: 'gold' },
      { id: 'art', tier: 'bronze' },
    ],
  }
  const boards = { ...league().boards, season: [ann, row(2, 'Bob', 40)] }
  open(`/league/private/${ID}`, { privateLeague: async () => league({ boards }) })
  const rows = within(await screen.findByRole('table')).getAllByRole('row')
  expect(rows[1]).toHaveTextContent(
    'Ann (you) , Film fanatic, Gold medal, Art aficionado, Bronze medal',
  )
  expect(rows[1]?.querySelectorAll('svg')).toHaveLength(2)
  expect(rows[2]?.querySelectorAll('svg')).toHaveLength(0)
})

it('ranks every view by one difficulty too', async () => {
  const level = (n: number) => ({
    season: [row(1, 'Bob', n), row(2, 'Ann', 1, true)],
    today: [row(1, 'Bob', n + 1), row(2, 'Ann', 1, true)],
    allTime: [row(1, 'Bob', n + 2), row(2, 'Ann', 1, true)],
    average: [row(1, 'Bob', n + 3), row(2, 'Ann', 1, true)],
  })
  open(`/league/private/${ID}`, {
    privateLeague: async () =>
      league({ levels: { easy: level(10), medium: level(20), hard: level(30) } }),
  })
  const first = () => within(screen.getByRole('table')).getAllByRole('row')[1]
  const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))
  expect(await screen.findByRole('radio', { name: 'Overall' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Weekly' })).toBeChecked()
  expect(first()).toHaveTextContent('Ann (you)')
  await pick('Medium')
  expect(first()).toHaveTextContent(/^1Bob.*20$/)
  expect(screen.getByRole('table')).toHaveAccessibleName(
    'Players in your league, highest Medium points first',
  )
  await pick('Today')
  expect(first()).toHaveTextContent(/^1Bob.*21$/)
  await pick('All time')
  expect(first()).toHaveTextContent(/^1Bob.*22$/)
  await pick('Average per day')
  await pick('Hard')
  expect(first()).toHaveTextContent(/^1Bob.*33\.0$/)
})

it('lets only the organiser invite and remove', async () => {
  const removed = league({ organiser: { code: 'GHJK2346', members: [] } })
  removed.boards.season = removed.boards.season.slice(0, 1)
  const remove = vi.fn(async () => removed)
  open(`/league/private/${ID}`, {
    privateLeague: async () => league(),
    removePrivateLeagueMember: remove,
  })
  expect(await screen.findByText('BCDF-2346')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Remove Bob' }))
  const dialog = screen.getByRole('dialog', { name: 'Remove Bob?' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
  expect(remove).toHaveBeenCalledWith(ID, 'm-bob')
  expect(await screen.findByText('GHJK-2346')).toBeVisible()
  expect(screen.queryByText('Manage players')).toBeNull()
  cleanup()

  open(`/league/private/${ID}`, { privateLeague: async () => league({ organiser: null }) })
  expect(await screen.findByRole('button', { name: 'Leave league' })).toBeVisible()
  for (const name of [/Share invite/, /New code/, /Remove/, /Shuffle/])
    expect(screen.queryByRole('button', { name })).toBeNull()
})

it('says so when the player is not in the league', async () => {
  open(`/league/private/${ID}`, { privateLeague: async () => null })
  expect(await screen.findByText("You're not in this league.")).toBeVisible()
})

it('says that starting one joins the main league, and under which name', async () => {
  open('/league/private', { privateLeagues: async () => ({ status: 'ready', leagues: [] }) })
  expect(await screen.findByText(/joins the main Tengle league too/)).toHaveTextContent(
    'see you as Ann.',
  )
})

it('takes a typed code to the invite, and joins from there', async () => {
  const join = vi.fn(async () => ({ ok: true as const, id: ID }))
  const router = open('/league/private', {
    privateLeagues: async () => ({ status: 'ready', leagues: [] }),
    privateLeagueInvite: async () => ({ status: 'open', name: 'Happy Otters', players: 1 }),
    joinPrivateLeague: join,
    privateLeague: async () => league({ organiser: null }),
  })
  const code = await screen.findByRole('textbox', { name: 'Code' })
  await userEvent.type(code, 'nope{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('8 letters and numbers')
  await userEvent.clear(code)
  await userEvent.type(code, 'bcdf 2346{Enter}')
  expect(await screen.findByRole('heading', { name: 'Join Happy Otters?' })).toBeVisible()
  expect(router.state.location.hash).toBe('#BCDF-2346')
  expect(screen.getByText(/You'll join the main Tengle league too/)).toBeVisible()
  expect(screen.getByRole('group', { name: 'Your name in this league' })).toHaveTextContent('Annie')
  expect(screen.getByRole('group', { name: 'Your name in the main league' })).toHaveTextContent(
    /Ann(?!ie)/,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Join' }))
  expect(join).toHaveBeenCalledWith('BCDF2346')
  expect(await screen.findByRole('table')).toBeVisible()
})

it.each([
  ['#BCDF-2346', 'gone', "That invite doesn't work."],
  ['#rubbish', 'open', "That invite doesn't work."],
  ['#BCDF-2346', 'full', 'Happy Otters is full.'],
] as const)('explains an invite that lets nobody in (%s, %s)', async (hash, status, text) => {
  open(`/league/invite${hash}`, {
    privateLeagueInvite: async () => ({ status, name: 'Happy Otters', players: 30 }),
  })
  expect(await screen.findByRole('heading', { name: text })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Join' })).toBeNull()
})

it('keeps the invite while a guest signs in, then opens it once', async () => {
  const invite = vi.fn(async () => ({ status: 'sign-in' as const }))
  open('/league/invite#BCDF-2346', { privateLeagueInvite: invite }, 'guest')
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible()
  // For someone signed in elsewhere, such as in the Home Screen app, which a link doesn't open.
  expect(
    screen.getByRole('region', { name: 'Already signed in somewhere else?' }),
  ).toHaveTextContent('BCDF-2346')
  await waitFor(async () =>
    expect(await defaultServices.progress.getLeagueInvite()).toBe('BCDF2346'),
  )
  cleanup()

  const back = open('/league?signin=linked', {
    league: async () => ({ status: 'not-joined', username: 'Ann' }),
    privateLeagueInvite: async () => ({ status: 'open', name: 'Happy Otters', players: 1 }),
  })
  expect(await screen.findByRole('heading', { name: 'Join Happy Otters?' })).toBeVisible()
  expect(back.state.location.search).toBe('?signin=linked')
  expect(await defaultServices.progress.getLeagueInvite()).toBeNull()
})
