import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import { formatPlayerReport, type PlayerReport } from '../../scripts/formatPlayerReport'
import { createDatabase, type Database } from '../../src/platform/db'
import { dailyRefs, seedRoundContent } from './fixtures'

const templateUrl = inject('databaseUrl')
const SQL = readFileSync(new URL('../../scripts/player-report.sql', import.meta.url), 'utf8')
// A Monday, so the week of 14 December is the newest full one.
const TODAY = '2026-12-21'
const DAYS = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', TODAY]

interface Play {
  day: string
  level?: 'easy' | 'medium' | 'hard'
  end?: 'completed' | 'expired' | 'busted'
  seconds?: number
  clock?: number
  /** Of the six answers, how many scored. */
  scored?: number
  /** The question an answer was revealed on. */
  reveal?: number
}

describe.skipIf(templateUrl === null)('player report (Postgres, as t10_app)', () => {
  let dbName: string
  let role: string
  let owner: pg.Client
  let ownerDb: Database
  let app: pg.Client

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u
  }

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `report_${suffix}`
    role = `t10_app_rp_${suffix.slice(0, 12)}`
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(
      `create database ${dbName} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
    )
    await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
    await admin.end()
    const url = withDb(dbName)
    owner = new pg.Client({ connectionString: url.toString() })
    await owner.connect()
    ownerDb = createDatabase({ url: url.toString(), poolMax: 1 })
    await seedRoundContent(ownerDb.db, DAYS[0] ?? TODAY, DAYS.slice(1))
    url.username = role
    url.password = 'it-only'
    app = new pg.Client({ connectionString: url.toString() })
    await app.connect()
  })

  afterEach(async () => {
    await owner.query('truncate player, usage_count cascade')
  })

  afterAll(async () => {
    await app.end()
    await ownerDb.pool.end()
    await owner.end()
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(`drop database ${dbName} with (force)`)
    await admin.query(`drop role ${role}`)
    await admin.end()
  })

  async function player(plays: Play[]): Promise<void> {
    const id = randomUUID()
    await owner.query(
      `insert into player (id, created_at, last_seen_at) values ($1, '2026-12-14Z', '2026-12-14Z')`,
      [id],
    )
    for (const [i, p] of plays.entries()) {
      const { level = 'easy', end = 'completed', seconds = 90, clock = 120, scored = 3 } = p
      const roundId = randomUUID()
      const start = new Date(Date.parse(`${p.day}T10:00:00Z`) + i * 600_000)
      const finish = new Date(start.getTime() + seconds * 1000)
      await owner.query(
        `insert into round (id, player_id, mode, daily_date, difficulty, timing, duration_ms, started_at, ends_at,
           finished_at, last_action_at, status, end_reason, score)
         values ($1, $2, 'daily', $3, $4, 'timed', $5, $6, $7, $8, $8, 'finished', $9, $10)`,
        [
          roundId,
          id,
          p.day,
          level,
          clock * 1000,
          start,
          new Date(start.getTime() + clock * 1000),
          finish,
          end,
          end === 'busted' ? 0 : scored,
        ],
      )
      for (const [position, q] of dailyRefs(level).entries()) {
        await owner.query(`insert into round_question values ($1, $2, $3, $4)`, [
          roundId,
          position,
          q.id,
          q.contentVersion,
        ])
        await owner.query(
          `insert into round_answer (round_id, position, status, input, result_kind, points)
           values ($1, $2, 'answered', 'x', $3, $4)`,
          [roundId, position, position < scored ? 'ranked' : 'none', position < scored ? 5 : 0],
        )
      }
      if (p.reveal !== undefined)
        await owner.query(`update round set reveal_position = $2, reveal_rank = 2 where id = $1`, [
          roundId,
          p.reveal,
        ])
      await owner.query(
        `insert into daily_progress (player_id, daily_date, ${level}_round_id, ${level}_score, first_finished_at, updated_at)
         values ($1, $2, $3, 0, $4, $4)
         on conflict (player_id, daily_date) do update set ${level}_round_id = $3, ${level}_score = 0`,
        [id, p.day, roundId, finish],
      )
    }
  }

  async function report(today = TODAY): Promise<PlayerReport> {
    await app.query(`select set_config('report.today', $1, false)`, [today])
    const res = await app.query<{ report: PlayerReport }>(SQL)
    const row = res.rows[0]
    if (!row) throw new Error('no report')
    return row.report
  }

  it('says nobody has played on an empty database', async () => {
    const r = await report()
    expect(r).toMatchObject({ weeks: [], firstRounds: [], categories: [] })
    expect(formatPlayerReport(r)).toContain('Nobody has played yet.')
  })

  it('counts returns, streaks and full Dailies in the week a player started', async () => {
    await player([
      { day: '2026-12-14' },
      { day: '2026-12-14', level: 'medium' },
      { day: '2026-12-14', level: 'hard' },
      { day: '2026-12-15' },
      { day: '2026-12-16' },
      { day: TODAY },
    ])
    await player([{ day: '2026-12-14' }])
    const r = await report()
    expect(r.weeks).toHaveLength(2)
    expect(r.weeks[0]).toMatchObject({ week: TODAY, complete: false, players: 1, new_players: 0 })
    expect(r.weeks[1]).toMatchObject({
      week: '2026-12-14',
      complete: true,
      players: 2,
      players_a_day: 0.6,
      new_players: 2,
      day1_due: 2,
      day1: 1,
      daily_days: 4,
      daily_all_three: 1,
      three_day_streaks: 1,
    })
  })

  it('waits for a whole return window before counting anyone as lost', async () => {
    await player([{ day: '2026-12-17' }])
    expect((await report('2026-12-18')).weeks[0]).toMatchObject({ day1_due: 0, day7_due: 0 })
    expect((await report('2026-12-19')).weeks[0]).toMatchObject({ day1_due: 1, day1: 0 })
    expect((await report('2026-12-30')).weeks.at(-1)).toMatchObject({ day7_due: 0 })
    expect((await report('2026-12-31')).weeks.at(-1)).toMatchObject({ day7_due: 1, day7: 0 })
  })

  it('says how often an answer was revealed, and how often that question then scored', async () => {
    await player([{ day: '2026-12-14', level: 'medium' }])
    expect(await report()).toMatchObject({ reveals: [] })
    // Two used it on a question that scored and one on a miss; the last didn't use it.
    await player([{ day: '2026-12-15', level: 'medium', reveal: 0 }])
    await player([{ day: '2026-12-15', level: 'medium', reveal: 2 }])
    await player([{ day: '2026-12-16', level: 'medium', reveal: 4 }])
    await player([{ day: '2026-12-16', level: 'medium' }])
    await player([{ day: '2026-12-16', level: 'hard' }])
    const r = await report()
    expect(r.reveals).toEqual([
      {
        week: '2026-12-14',
        difficulty: 'medium',
        // Not the round from the day before the first reveal.
        rounds: 4,
        used: 3,
        scored: 2,
        points: 5,
        others: 21,
        others_scored: 10,
      },
    ])
    expect(formatPlayerReport(r)).toContain('## Answers revealed')
  })

  it('keeps first rounds on the old and the new clock apart', async () => {
    await player([{ day: '2026-12-14', end: 'expired', seconds: 120 }])
    await player([{ day: '2026-12-15' }, { day: '2026-12-16', clock: 180 }])
    await player([{ day: '2026-12-17', clock: 180 }])
    const { firstRounds } = await report()
    expect(firstRounds).toMatchObject([
      { difficulty: 'easy', clock_seconds: 120, players: 2, timed_out: 1, never_played_again: 1 },
      { difficulty: 'easy', clock_seconds: 180, players: 1, timed_out: 0, never_played_again: 1 },
    ])
  })

  it('leaves out scripted players, but not a person wiped out in seconds', async () => {
    await player([{ day: '2026-12-14', seconds: 3 }])
    await player([{ day: '2026-12-14', level: 'hard', end: 'busted', seconds: 5 }])
    const r = await report()
    expect(r.automatedPlayersLeftOut).toBe(1)
    expect(r.weeks[1]).toMatchObject({ players: 1, new_players: 1, daily_days: 1 })
  })

  it('adds up visits and offers by week, and lists reported questions first', async () => {
    await player([{ day: '2026-12-14' }])
    const [asked, flagged] = dailyRefs('easy')
    await owner.query(
      `insert into usage_count (day, event, detail, count) values
         ('2026-12-14', 'visit', 'new_share', 3), ('2026-12-20', 'visit', 'new_other', 1),
         ('2026-12-15', 'visit_played', 'new_share', 1), ('2026-12-21', 'visit', 'returning_app', 5),
         ('2026-12-16', 'more_info', $1, 9), ('2026-12-16', 'question_flagged', $2, 1)`,
      [asked?.id, flagged?.id],
    )
    const r = await report()
    expect(r.usage[1]).toMatchObject({
      week: '2026-12-14',
      counts: { 'visit.new_share': 3, 'visit.new_other': 1, 'visit_played.new_share': 1 },
    })
    expect(r.usage[0]?.counts).toEqual({ 'visit.returning_app': 5 })
    expect(r.questions).toMatchObject([
      { question_id: flagged?.id, flagged: 1, more_info: 0 },
      { question_id: asked?.id, flagged: 0, more_info: 9 },
    ])
    expect(formatPlayerReport(r)).toContain('| 2026-12-14 | 1 of 4 (25%) | – | 3 | 0 |')
  })

  it('says what share of players hold each achievement, leaving out scripted ones', async () => {
    await player([{ day: '2026-12-14' }])
    await player([{ day: '2026-12-14' }])
    await player([{ day: '2026-12-14', seconds: 3 }])
    expect(formatPlayerReport(await report())).toContain('None earned yet.')
    await owner.query(
      `insert into player_achievement (player_id, achievement_id, earned_at)
       select id, 'off-the-mark', now() from player`,
    )
    await owner.query(
      `insert into player_achievement (player_id, achievement_id, earned_at)
       select player_id, 'ten-pointer', now() from round
       where finished_at - started_at > interval '10 seconds' limit 1`,
    )
    const r = await report()
    expect(r.achievements).toEqual([
      { id: 'off-the-mark', holders: 2, players: 2 },
      { id: 'ten-pointer', holders: 1, players: 2 },
    ])
    expect(formatPlayerReport(r)).toContain('| Ten-pointer | 1 of 2 (50%) |')
  })

  it('scores categories without wiped-out rounds', async () => {
    await player([
      { day: '2026-12-14', scored: 2 },
      { day: '2026-12-15', level: 'hard', end: 'busted', scored: 0 },
    ])
    const r = await report()
    expect(r.categories).toMatchObject([{ answers: 6, scored: 2 }])
    expect(formatPlayerReport(r)).toContain('2 of 6 (33%)')
  })
})
