import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { LeagueStanding, LeagueView } from '@t10/contracts'
import { AccountContext } from '../../hooks/useAccount'
import { AppContext, defaultServices } from '../../hooks/useApp'
import { ordinal, timeLeft } from '../../lib/leagueTarget'
import { lastWeekText, League } from './League'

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

function open(
  league: LeagueView[],
  over: object = {},
  path = '/league',
  { leagueTiers = true } = {},
) {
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
          features: { leagues: true, leagueTiers, signIn: ['google', 'apple', 'email'] },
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

  it('while placing, polls with a growing wait and then says the points are safe', async () => {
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
      expect(status()).toContain('Your points are safe')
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
    expect(await screen.findByText('BraveOtter42')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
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

    it("asks you to play when you haven't at all this week", async () => {
      const standings = [
        standing(1, { username: 'Ada', points: 100 }),
        standing(2, { username: 'Bo', points: 0, daysPlayed: 0, you: true }),
      ]
      open([active({ standings })])
      expect(await screen.findByText(/haven't played/)).toHaveTextContent(
        "You haven't played this week. Play today's Daily to get your first points.",
      )
      expect(screen.queryByText(/to pass Ada/)).not.toBeInTheDocument()
      expect(screen.getByText('Bo (you)')).toBeInTheDocument()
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

  describe('views beyond the week (ADR-0037)', () => {
    const rows = (...values: [string, number, number][]) =>
      values.map(([username, value, daysPlayed], i) => ({
        rank: i + 1,
        username,
        avatarId: 'default',
        value,
        daysPlayed,
        you: username === 'Bo',
      }))
    const active = (over: object = {}): LeagueView => ({
      status: 'active',
      tier: 'silver',
      week,
      standings: [
        standing(1, { username: 'Ada', points: 100, outcome: 'promoted' }),
        standing(2, { username: 'Bo', points: 80, you: true }),
      ],
      records: {
        today: rows(['Bo', 30, 1], ['Ada', 0, 0]),
        allTime: rows(['Ada', 900, 12], ['Bo', 400, 8]),
        average: rows(['Ada', 75, 12], ['Bo', 50, 8]),
      },
      lastWeek: null,
      ...over,
    })
    const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))
    const table = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent)

    it('opens on Weekly, and each view ranks by its own number without moving anyone', async () => {
      open([active()])
      const group = await screen.findByRole('radiogroup', { name: 'Rank players by' })
      expect(within(group).getByRole('radio', { name: 'Weekly' })).toBeChecked()
      expect(screen.getByText(/to pass Ada/)).toBeInTheDocument()

      await pick('Today')
      expect(table()).toEqual(['1Bo (you)Played today30', '2AdaNot played yet0'])
      expect(screen.queryByText(/going up/)).not.toBeInTheDocument()
      expect(screen.queryByText(/to pass Ada/)).not.toBeInTheDocument()

      await pick('All time')
      expect(table()).toEqual(['1Ada12 days played900', '2Bo (you)8 days played400'])

      await pick('Average per day')
      expect(table()).toEqual(['1Ada12 days played75.0', '2Bo (you)8 days played50.0'])

      await pick('Weekly')
      expect(screen.getByText(/going up/)).toBeInTheDocument()
    })

    it('ranks every view by one difficulty too, and keeps it when the view changes', async () => {
      const level = (value: number) => ({
        today: rows(['Ada', value, 1], ['Bo', 0, 0]),
        allTime: rows(['Bo', value + 100, 3], ['Ada', 1, 1]),
        average: rows(['Bo', value + 0.5, 3], ['Ada', 1, 1]),
      })
      open([active({ levelRecords: { easy: level(10), medium: level(20), hard: level(30) } })])
      await screen.findByRole('radiogroup', { name: 'Rank players by' })
      await pick('Today')
      const levels = screen.getByRole('radiogroup', { name: 'Show points from' })
      expect(
        within(levels)
          .getAllByRole('radio')
          .map((r) => r.parentElement?.textContent),
      ).toEqual(['Overall', 'Easy', 'Medium', 'Hard'])
      expect(table()[0]).toBe('1Bo (you)Played today30')

      await pick('Hard')
      expect(table()).toEqual(['1AdaPlayed today30', '2Bo (you)Not played yet0'])
      expect(screen.getByRole('table')).toHaveAccessibleName(
        "Players in your league, highest Hard points in today's Daily first",
      )
      expect(screen.getByText(/^Hard points from today's Daily\./)).toBeVisible()

      await pick('All time')
      expect(screen.getByRole('radio', { name: 'Hard' })).toBeChecked()
      expect(table()[0]).toBe('1Bo (you)3 days played130')
      await pick('Average per day')
      expect(table()[0]).toBe('1Bo (you)3 days played30.5')
      await pick('Overall')
      expect(table()[0]).toBe('1Ada12 days played75.0')
    })

    it('offers no difficulties on a view the server has none for', async () => {
      open([active()])
      await screen.findByRole('radiogroup', { name: 'Rank players by' })
      await pick('Today')
      expect(screen.queryByRole('radio', { name: 'Easy' })).not.toBeInTheDocument()
    })

    it('shows only the week from a server without the views', async () => {
      open([active({ records: undefined })])
      await screen.findAllByRole('row')
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    })
  })

  it('shuffles the name before joining', async () => {
    open([{ status: 'not-joined', username: 'BraveOtter42' }], {
      shuffleName: async () => ({ ok: true, name: 'LuckyYak77' }),
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Shuffle name' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('LuckyYak77'))
  })

  describe('Report a name (ADR-0041)', () => {
    const board = (reportableNames: string[]): LeagueView => ({
      status: 'active',
      tier: 'bronze',
      week,
      lastWeek: null,
      standings: [standing(1, { you: true }), standing(2, { username: 'QuizFox7' })],
      reportableNames,
    })
    const report = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Report a name' }))
      expect(screen.getByRole('button', { name: 'Report' })).toBeDisabled()
      await userEvent.selectOptions(screen.getByLabelText('Which name?'), 'QuizFox7')
      await userEvent.click(screen.getByRole('button', { name: 'Report' }))
    }

    it('sends the picked name and loads the board again', async () => {
      const reportName = vi.fn(async () => true)
      open([board(['QuizFox7']), board([])], { reportName })
      await report()
      expect(reportName).toHaveBeenCalledWith('QuizFox7')
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Report a name' })).not.toBeInTheDocument(),
      )
    })

    it('says when there were too many reports', async () => {
      open([board(['QuizFox7'])], { reportName: async () => false })
      await report()
      expect(await screen.findByRole('alert')).toHaveTextContent('Try again tomorrow')
    })

    it('is not offered when every name is made up', async () => {
      open([board([])])
      await screen.findByRole('table')
      expect(screen.queryByRole('button', { name: 'Report a name' })).not.toBeInTheDocument()
    })
  })

  it('shows a name changed in the header while the board is open', async () => {
    const standings = (username: string): LeagueView => ({
      status: 'active',
      tier: 'bronze',
      week,
      lastWeek: null,
      standings: [standing(1, { you: true, username })],
    })
    const league = vi
      .fn<() => Promise<LeagueView>>()
      .mockResolvedValueOnce(standings('BraveOtter42'))
      .mockResolvedValue(standings('LuckyYak77'))
    const views = Object.assign(
      Object.create(defaultServices.views) as typeof defaultServices.views,
      { league },
    )
    const page = (name: string | null) => (
      <AppContext.Provider value={{ ...defaultServices, views, clock: { now: () => NOW } }}>
        <AccountContext.Provider
          value={{
            account: name === null ? null : { kind: 'registered', name, streak: 0, logins: [] },
            features: null,
            setName: () => {},
          }}
        >
          <MemoryRouter>
            <League />
          </MemoryRouter>
        </AccountContext.Provider>
      </AppContext.Provider>
    )
    const { rerender } = render(page(null))
    expect(await screen.findByText('BraveOtter42 (you)')).toBeInTheDocument()
    // The account arriving is not a change.
    rerender(page('BraveOtter42'))
    expect(league).toHaveBeenCalledOnce()
    rerender(page('LuckyYak77'))
    expect(await screen.findByText('LuckyYak77 (you)')).toBeInTheDocument()
    expect(league).toHaveBeenCalledTimes(2)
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

  it('welcomes a player in their first league week instead of telling them about the last', async () => {
    const first: LeagueView = {
      status: 'active',
      tier: 'bronze',
      week,
      standings: [standing(1, { you: true })],
      firstWeek: true,
      lastWeek: null,
    }
    open([first])
    expect(await screen.findByText(/^This is your first league week\./)).toBeInTheDocument()
    expect(screen.queryByText(/Last week you came/)).not.toBeInTheDocument()
    cleanup()
    open([{ ...first, firstWeek: false }])
    await screen.findByRole('table')
    expect(screen.queryByText(/first league week/)).not.toBeInTheDocument()
  })

  describe('while there is only Bronze (ADR-0049)', () => {
    const only = { leagueTiers: false }

    it('says nothing about moving up or down, and why everyone is here', async () => {
      const last = { tier: 'bronze', rank: 1, points: 228, outcome: 'stayed' } as const
      open(
        [
          {
            status: 'active',
            tier: 'bronze',
            week,
            standings: [standing(1, { you: true }), standing(2)],
            lastWeek: last,
          },
        ],
        {},
        '/league',
        only,
      )
      expect(await screen.findByText('Last week you came 1st with 228 points.')).toBeInTheDocument()
      expect(screen.getByText('You lead by 1 point.')).toBeInTheDocument()
      expect(screen.getByText(/Everyone plays in Bronze for now/)).toBeInTheDocument()
      expect(document.body).not.toHaveTextContent(/moves? (up|down)|moved|staying|[▲▼]/)
    })

    it('has rules without them too', async () => {
      open([{ status: 'not-joined', username: 'BraveOtter42' }], {}, '/league', only)
      expect(await screen.findByText(/Up to 100 players/)).toBeInTheDocument()
      expect(document.body).not.toHaveTextContent(/move up|move down/)
    })

    it('welcomes a new player without promising a move', async () => {
      open(
        [
          {
            status: 'active',
            tier: 'bronze',
            week,
            standings: [standing(1, { you: true })],
            firstWeek: true,
            lastWeek: null,
          },
        ],
        {},
        '/league',
        only,
      )
      expect(await screen.findByText(/^This is your first league week\./)).not.toHaveTextContent(
        /moves/,
      )
    })
  })

  describe('between two weeks (ADR-0047)', () => {
    const lastTable = {
      final: false,
      tier: 'silver' as const,
      standings: [
        standing(1, { username: 'Ada', points: 100, outcome: 'promoted' }),
        standing(2, { username: 'Bo', points: 80, you: true }),
      ],
      records: {
        today: [
          { rank: 1, username: 'Bo', avatarId: 'default', value: 12, daysPlayed: 1, you: true },
          { rank: 2, username: 'Ada', avatarId: 'default', value: 0, daysPlayed: 0, you: false },
        ],
        allTime: [],
        average: [],
      },
      reportableNames: ['Ada'],
    }
    const waiting = (over: object = {}): LeagueView => ({
      status: 'waiting',
      reason: 'placing',
      tier: 'silver',
      week,
      lastWeek: null,
      resultsAt: new Date(NOW + 10 * 60_000).toISOString(),
      lastTable,
      ...over,
    })
    const at = new Date(NOW + 10 * 60_000).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    })

    it("says the points are safe and when the table comes, over last week's table", async () => {
      open([waiting()])
      expect((await screen.findByText(/adding up/)).textContent).toBe(
        `We're adding up last week's results. Your points this week are safe, and your new table will be here by ${at}.`,
      )
      expect(screen.getByRole('heading', { name: "Last week's table" })).toBeInTheDocument()
      expect(screen.getByText('Bo (you)')).toBeInTheDocument()
      expect(screen.getByText(/aren't final yet/)).toBeInTheDocument()
      // Advice for a week that is over would be wrong.
      expect(screen.queryByText(/to pass/)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Report a name' })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: 'Last week' })).toBeChecked()

      await userEvent.click(screen.getByRole('radio', { name: 'Today' }))
      expect(within(screen.getByRole('table')).getByText('12')).toBeInTheDocument()
    })

    it('names no time once it has passed', async () => {
      open([waiting({ resultsAt: new Date(NOW - 1).toISOString() })])
      expect(await screen.findByText(/adding up/)).toHaveTextContent(
        'your new table will be here in a few minutes.',
      )
    })

    it("asks for a Daily above last week's final table", async () => {
      open([
        waiting({
          reason: 'play',
          resultsAt: undefined,
          lastWeek: { tier: 'silver', rank: 2, points: 80, outcome: 'stayed' },
          lastTable: { ...lastTable, final: true },
        }),
      ])
      expect(
        await screen.findByRole('heading', { name: "Play a Daily to enter this week's league." }),
      ).toBeInTheDocument()
      expect(screen.getByText(/final places/)).toBeInTheDocument()
      expect(screen.getByText('Bo (you)')).toBeInTheDocument()
    })

    it('has nothing here that deletes results: leaving is in Settings', async () => {
      open([waiting()])
      await screen.findByText(/adding up/)
      expect(screen.queryByRole('button', { name: /Leave/ })).not.toBeInTheDocument()
    })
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
    expect(lastWeekText({ tier: 'gold', rank: 9, points: 1, outcome: 'stayed' })).toBe(
      'Last week you came 9th in Gold with 1 point and stayed.',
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
