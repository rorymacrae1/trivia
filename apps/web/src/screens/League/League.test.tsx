import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { LeagueStanding, LeagueView } from '@t10/contracts'
import { AccountContext } from '../../hooks/useAccount'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { ordinal } from '../../lib/leagueTarget'
import { lastWeekText, League, timeLeft } from './League'

const NOW = Date.UTC(2026, 11, 23, 12)
const week = {
  firstDate: '2026-12-21',
  lastDate: '2026-12-27',
  endsAt: '2026-12-28T00:00:00.000Z',
}
const standing = (rank: number, over: Partial<LeagueStanding> = {}): LeagueStanding => ({
  rank,
  username: `Player${rank}`,
  avatarId: 'default',
  points: 100 - rank,
  daysPlayed: 2,
  you: false,
  outcome: 'stayed',
  ...over,
})

function open(league: LeagueView[], over: object = {}, path = '/league') {
  const next = vi.fn(async () => (league.length > 1 ? league.shift() : league[0]))
  const views = Object.assign(
    Object.create(defaultServices.views) as typeof defaultServices.views,
    { league: next, ...over },
  )
  render(
    <AppContext.Provider value={{ ...defaultServices, views, clock: { now: () => NOW } }}>
      <AccountContext.Provider
        value={{
          account: null,
          features: { leagues: true, signIn: ['google', 'apple', 'email'] },
          setName: () => {},
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <League />
        </MemoryRouter>
      </AccountContext.Provider>
    </AppContext.Provider>,
  )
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
afterEach(cleanup)

describe('League', () => {
  it('says how far the player climbed since they last looked, and only once', async () => {
    window.localStorage.clear()
    const board = (mine: number): LeagueView => ({
      status: 'active',
      tier: 'bronze',
      week,
      lastWeek: null,
      standings: [1, 2, 3, 4, 5].map((r) =>
        standing(r, r === mine ? { you: true, username: 'Me' } : {}),
      ),
    })
    const look = async (mine: number) => {
      const saved = vi.spyOn(defaultServices.progress, 'saveLeaguePlace')
      open([board(mine)])
      await waitFor(() => expect(saved).toHaveBeenCalled())
      // The answer to that look is in; let it render.
      await act(async () => {})
      saved.mockRestore()
      const said = screen.queryByText(/since you last looked/)?.textContent ?? null
      cleanup()
      return said
    }
    expect(await look(5)).toBeNull()
    expect(await look(3)).toBe('Up 2 places since you last looked.')
    expect(await look(3)).toBeNull()
    // Going down is shown by the board alone.
    expect(await look(4)).toBeNull()
    expect(await look(3)).toBe('Up 1 place since you last looked.')
  })

  it('while placing, polls with a growing wait and then says when the place arrives', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const placing: LeagueView = {
        status: 'waiting',
        reason: 'placing',
        tier: 'bronze',
        week,
        lastWeek: null,
      }
      open([placing])
      const status = () => screen.getByRole('status').textContent ?? ''
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(status()).toContain('This can take a moment')
      // Waits of 4, 8, 16 and 32 seconds: 60 s in all.
      for (const ms of [4_000, 8_000, 16_000, 32_000]) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms - 1)
        })
        expect(status()).toContain('This can take a moment')
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1)
        })
      }
      expect(status()).toContain('once last week')
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks a guest to sign in', async () => {
    open([{ status: 'sign-in' }])
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
  })

  it('shows the name others will see before joining, then the league', async () => {
    const joinLeague = vi.fn(async () => ({ status: 'off' }))
    open(
      [
        { status: 'not-joined', username: 'BraveOtter42' },
        { status: 'waiting', reason: 'play', tier: 'bronze', week, lastWeek: null },
      ],
      { joinLeague },
    )
    expect(await screen.findByRole('textbox', { name: 'Your name in the league' })).toHaveValue(
      'BraveOtter42',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Join' }))
    expect(joinLeague).toHaveBeenCalledOnce()
    expect(await screen.findByRole('heading', { name: 'Bronze League' })).toBeInTheDocument()
    expect(screen.getByText('4 days left')).toBeInTheDocument()
  })

  describe('difficulty boards (ADR-0019 §7)', () => {
    const board = (names: [string, number, number][], you: string) =>
      names.map(([username, points, daysPlayed], i) => ({
        rank: i + 1,
        username,
        avatarId: 'default',
        points,
        daysPlayed,
        you: username === you,
      }))
    const active = (over: object = {}): LeagueView => ({
      status: 'active',
      tier: 'silver',
      week,
      standings: [
        standing(1, { username: 'Ada', points: 100, outcome: 'promoted' }),
        standing(2, { username: 'Bo', points: 80, you: true }),
      ],
      boards: {
        easy: board(
          [
            ['Bo', 60, 2],
            ['Ada', 40, 2],
          ],
          'Bo',
        ),
        medium: board(
          [
            ['Ada', 30, 1],
            ['Bo', 20, 1],
          ],
          'Bo',
        ),
        hard: board(
          [
            ['Ada', 30, 1],
            ['Bo', 0, 0],
          ],
          'Bo',
        ),
      },
      lastWeek: null,
      ...over,
    })
    const names = () =>
      screen
        .getAllByRole('rowheader')
        .map((h) => h.textContent?.replace(/\s*\(you\).*|\d+ days? played/g, '').trim())

    it('starts on Overall, with who moves, and switches to one difficulty with none', async () => {
      open([active()])
      const group = await screen.findByRole('radiogroup', { name: 'Show points from' })
      expect(within(group).getByRole('radio', { name: 'Overall' })).toBeChecked()
      expect(names()).toEqual(['Ada', 'Bo'])
      expect(screen.getByText(/going up/)).toBeInTheDocument()
      expect(screen.getByText(/moves up and/)).toBeInTheDocument()

      await userEvent.click(within(group).getByRole('radio', { name: 'Easy' }))
      expect(names()).toEqual(['Bo', 'Ada'])
      expect(screen.queryByText(/going up/)).not.toBeInTheDocument()
      expect(screen.getByRole('table')).toHaveAccessibleName(
        'Players in your league, highest Easy points first',
      )
      expect(
        screen.getByText(/Easy points only\. Who moves up or down is decided on Overall/),
      ).toBeVisible()
      expect(screen.queryByText(/haven't played/)).not.toBeInTheDocument()

      await userEvent.click(within(group).getByRole('radio', { name: 'Overall' }))
      expect(screen.getByText(/going up/)).toBeInTheDocument()
    })

    it("asks you to play a difficulty you haven't", async () => {
      open([active()])
      await userEvent.click(await screen.findByRole('radio', { name: 'Hard' }))
      expect(screen.getByRole('status')).toHaveTextContent(
        "You haven't played Hard this week. Play today's Daily to get on this board.",
      )
      expect(screen.getByRole('link', { name: 'Go to the Daily' })).toHaveAttribute(
        'href',
        '/daily',
      )
    })

    it('keeps the choice when the league reloads', async () => {
      open([active(), active({ standings: [standing(1, { you: true, username: 'Bo' })] })])
      await userEvent.click(await screen.findByRole('radio', { name: 'Medium' }))
      expect(screen.getByRole('radio', { name: 'Medium' })).toBeChecked()
    })

    it('shows only Overall from a server without boards', async () => {
      open([active({ boards: undefined })])
      await screen.findAllByRole('row')
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
      expect(screen.getByText(/going up/)).toBeInTheDocument()
    })
  })

  it('saves a changed name before joining', async () => {
    const calls: string[] = []
    const updateUsername = vi.fn(async (name: string) => {
      calls.push(`name:${name}`)
      return { ok: true as const, name }
    })
    const joinLeague = vi.fn(async () => {
      calls.push('join')
      return { status: 'off' as const }
    })
    open(
      [
        { status: 'not-joined', username: 'BraveOtter42' },
        { status: 'waiting', reason: 'play', tier: 'bronze', week, lastWeek: null },
      ],
      { updateUsername, joinLeague },
    )
    const input = await screen.findByRole('textbox', { name: 'Your name in the league' })
    await userEvent.clear(input)
    await userEvent.type(input, 'Quiz_Rory')
    await userEvent.click(screen.getByRole('button', { name: 'Join' }))
    await screen.findByRole('heading', { name: 'Bronze League' })
    expect(calls).toEqual(['name:Quiz_Rory', 'join'])
  })

  it.each([
    ['taken', 'Someone already has that name'],
    ['not-allowed', "That name isn't allowed"],
  ] as const)('stays on the form when the name is %s', async (reason, text) => {
    const joinLeague = vi.fn()
    open([{ status: 'not-joined', username: 'BraveOtter42' }], {
      updateUsername: async () => ({ ok: false, reason }),
      joinLeague,
    })
    const input = await screen.findByRole('textbox', { name: 'Your name in the league' })
    await userEvent.clear(input)
    await userEvent.type(input, 'Taken_Name')
    await userEvent.click(screen.getByRole('button', { name: 'Join' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(joinLeague).not.toHaveBeenCalled()
  })

  it('checks the name before sending it', async () => {
    const updateUsername = vi.fn()
    const joinLeague = vi.fn()
    open([{ status: 'not-joined', username: 'BraveOtter42' }], { updateUsername, joinLeague })
    const input = await screen.findByRole('textbox', { name: 'Your name in the league' })
    await userEvent.clear(input)
    await userEvent.type(input, 'no spaces!')
    await userEvent.click(screen.getByRole('button', { name: 'Join' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('3 to 20 letters')
    expect(updateUsername).not.toHaveBeenCalled()
    expect(joinLeague).not.toHaveBeenCalled()
  })

  it('lists the league in order, says who is moving, and marks the player', async () => {
    open([
      {
        status: 'active',
        tier: 'silver',
        week,
        standings: [
          standing(1, { outcome: 'promoted' }),
          standing(2, { you: true, daysPlayed: 1 }),
          standing(3, { outcome: 'relegated' }),
        ],
        lastWeek: { tier: 'bronze', rank: 3, points: 210, outcome: 'promoted' },
      },
    ])
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(rows).toHaveLength(3)
    const [first, you, last] = rows as [HTMLElement, HTMLElement, HTMLElement]
    expect(first).toHaveTextContent('going up')
    expect(you).toHaveAttribute('aria-current', 'true')
    expect(within(you).getByRole('rowheader')).toHaveTextContent('Player2 (you)1 day played')
    expect(last).toHaveTextContent('going down')
    expect(
      screen.getByText('Last week you came 3rd in Bronze with 210 points and moved up.'),
    ).toBeInTheDocument()
    // What it takes: Player1 has 99 and goes up, the player has 98.
    expect(
      screen.getByText('2 points to pass Player1. 2 points to reach the promotion places.'),
    ).toBeInTheDocument()
  })

  it('leaves only after confirming', async () => {
    const leaveLeague = vi.fn(async () => {})
    open(
      [
        { status: 'waiting', reason: 'play', tier: 'gold', week, lastWeek: null },
        { status: 'not-joined', username: 'BraveOtter42' },
      ],
      { leaveLeague },
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Leave leagues' }))
    expect(leaveLeague).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(leaveLeague).toHaveBeenCalledOnce())
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument()
  })
})

describe('League text', () => {
  it.each([
    ['2026-12-28T00:00:00.000Z', '4 days left'],
    ['2026-12-24T12:00:00.000Z', '1 day left'],
    ['2026-12-23T17:30:00.000Z', '5 hours left'],
    ['2026-12-23T12:30:00.000Z', 'Under an hour left'],
    ['2026-12-23T11:00:00.000Z', 'This week has ended'],
  ])('%s → %s', (endsAt, text) => {
    expect(timeLeft(endsAt, NOW)).toBe(text)
  })

  it('ordinals and outcomes', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 30].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '30th',
    ])
    expect(lastWeekText({ tier: 'gold', rank: 28, points: 0, outcome: 'relegated' })).toBe(
      'Last week you came 28th in Gold with 0 points and moved down.',
    )
    const first = { tier: 'gold', rank: 1, points: 400, outcome: 'stayed' } as const
    expect(lastWeekText({ ...first, review: 'held' })).toBe(
      "Last week you came 1st in Gold with 400 points. We're checking that score, so you haven't changed league yet.",
    )
    expect(lastWeekText({ ...first, review: 'upheld' })).toBe(
      "Last week you came 1st in Gold with 400 points. We checked that score and it didn't count.",
    )
  })
})
