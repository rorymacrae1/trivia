import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { MissedRow } from '../../scripts/missedAnswers'
import { createDatabase, type Database } from '../../src/platform/db'
import { dailyRefs, seedRoundContent } from './fixtures'

const templateUrl = inject('databaseUrl')
const SQL = readFileSync(new URL('../../scripts/missed-answers.sql', import.meta.url), 'utf8')
const TODAY = '2026-12-21'
const DAYS = ['2026-11-23', '2026-11-24', TODAY]

describe.skipIf(templateUrl === null)('missed answers (Postgres, as t10_app)', () => {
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
    dbName = `missed_${suffix}`
    role = `t10_app_ma_${suffix.slice(0, 12)}`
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
    await owner.query('truncate player cascade')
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

  interface Miss {
    typed: string
    day?: string
    kind?: 'none' | 'ranked'
    source?: 'live' | 'import'
    seconds?: number
    atMs?: number
  }

  async function player(misses: Miss[]): Promise<void> {
    const id = randomUUID()
    await owner.query(
      `insert into player (id, created_at, last_seen_at) values ($1, '2026-11-20Z', '2026-11-20Z')`,
      [id],
    )
    const q = dailyRefs('easy')[0]
    for (const m of misses) {
      const { typed, day = TODAY, kind = 'none', source = 'live', seconds = 90, atMs = 5000 } = m
      const roundId = randomUUID()
      const start = new Date(`${day}T10:00:00Z`)
      const at = (s: number) => new Date(start.getTime() + s * 1000)
      await owner.query(
        `insert into round (id, player_id, source, mode, categories, difficulty, timing, duration_ms, started_at, ends_at,
           finished_at, last_action_at, status, end_reason, score)
         values ($1, $2, $3, 'unlimited', '{}', 'easy', 'timed', 120000, $4, $5, $6, $6, 'finished', 'completed', 0)`,
        [roundId, id, source, start, at(120), at(seconds)],
      )
      await owner.query(`insert into round_question values ($1, 0, $2, $3)`, [
        roundId,
        q?.id,
        q?.contentVersion,
      ])
      await owner.query(
        `insert into round_answer (round_id, position, status, input, result_kind, at_ms)
         values ($1, 0, 'answered', $2, $3, $4)`,
        [roundId, typed, kind, atMs],
      )
    }
  }

  async function rows(): Promise<MissedRow[]> {
    await app.query(`select set_config('report.today', $1, false)`, [TODAY])
    return (await app.query<MissedRow>(SQL)).rows
  }

  it('counts the players behind each wrong answer, however it was written', async () => {
    await player([{ typed: 'The Kight!' }, { typed: 'the  kight' }])
    await player([{ typed: 'THE KIGHT' }, { typed: 'other' }])
    expect(await rows()).toEqual([
      { questionId: 'round-easy-1', typed: 'the kight', players: 2 },
      { questionId: 'round-easy-1', typed: 'other', players: 1 },
    ])
  })

  it('covers four weeks', async () => {
    await player([
      { typed: 'too old', day: '2026-11-23' },
      { typed: 'just in', day: '2026-11-24' },
    ])
    expect((await rows()).map((r) => r.typed)).toEqual(['just in'])
  })

  it('leaves out right answers, imported rounds, half answers, blanks and scripts', async () => {
    await player([
      { typed: 'right', kind: 'ranked' },
      { typed: 'imported', source: 'import' },
      { typed: 'hal', atMs: 120_000 },
      { typed: '?!' },
    ])
    await player([{ typed: 'script', seconds: 4 }])
    expect(await rows()).toEqual([])
  })
})
