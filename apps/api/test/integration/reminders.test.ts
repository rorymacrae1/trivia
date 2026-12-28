import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { Features, MeResponse, RoundView } from '@t10/contracts'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { SESSION_COOKIE } from '../../src/modules/identity'
import { sendDueReminders, type PushSend } from '../../src/modules/reminders'
import { seedRoundContent } from './fixtures'

const templateUrl = inject('databaseUrl')

const TODAY = '2026-12-09'
// 08:30 London (GMT in December).
const T0 = Date.parse(`${TODAY}T08:30:00Z`)
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const VAPID = {
  VAPID_PUBLIC_KEY: 'BPublicKeyForTestsOnly',
  VAPID_PRIVATE_KEY: 'private-key-for-tests-only',
  VAPID_SUBJECT: 'mailto:reminders@example.test',
}
const FCM = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`
const keys = { p256dh: 'BKeyForTests', auth: 'authForTests' }

describe.skipIf(templateUrl === null)('reminders (ADR-0028, Postgres, as t10_app)', () => {
  let dbName: string
  let role: string
  let owner: pg.Client
  let ownerDb: Database
  let appDb: Database
  let appUrl: string
  let now = T0
  const apps: FastifyInstance[] = []
  const sent: string[] = []
  const bodies: string[] = []
  const ttls: number[] = []
  let outcome: Awaited<ReturnType<PushSend>> = 'sent'
  const pushSend: PushSend = async (sub, payload, ttlSeconds) => {
    sent.push(sub.endpoint)
    ttls.push(ttlSeconds)
    bodies.push((JSON.parse(payload) as { body: string }).body)
    return outcome
  }

  const withDb = (db: string) => {
    const u = new URL(templateUrl ?? '')
    u.pathname = `/${db}`
    return u
  }

  beforeAll(async () => {
    const suffix = randomUUID().replaceAll('-', '')
    dbName = `reminders_${suffix}`
    role = `t10_app_rm_${suffix.slice(0, 12)}`
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(
      `create database ${dbName} template ${new URL(templateUrl ?? '').pathname.slice(1)}`,
    )
    await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
    await admin.end()
    const ownerUrl = withDb(dbName)
    owner = new pg.Client({ connectionString: ownerUrl.toString() })
    await owner.connect()
    await owner.query('select t10_create_round_action_partitions($1, 3)', [
      new Date(T0 - 7 * 86_400_000),
    ])
    ownerDb = createDatabase({ url: ownerUrl.toString(), poolMax: 2 })
    await seedRoundContent(ownerDb.db, TODAY, [])
    ownerUrl.username = role
    ownerUrl.password = 'it-only'
    appUrl = ownerUrl.toString()
    appDb = createDatabase({ url: appUrl, poolMax: 2 })
  })

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()))
    await owner.query('truncate player cascade')
    sent.length = 0
    bodies.length = 0
    ttls.length = 0
    outcome = 'sent'
    now = T0
  })

  afterAll(async () => {
    await appDb.pool.end()
    await ownerDb.pool.end()
    await owner.end()
    const admin = new pg.Client({ connectionString: withDb('postgres').toString() })
    await admin.connect()
    await admin.query(`drop database ${dbName} with (force)`)
    await admin.query(`drop role ${role}`)
    await admin.end()
  })

  async function make(extra: Record<string, string> = VAPID): Promise<FastifyInstance> {
    const app = await buildApp({
      config: loadConfig({
        ...extra,
        NODE_ENV: 'test',
        DATABASE_URL: appUrl,
        SESSION_TOKEN_PEPPER: PEPPER,
        ROUND_SWEEP_INTERVAL_MS: '0',
        JOB_POLL_INTERVAL_MS: '0',
      }),
      clock: { now: () => now },
      logger: false,
      pushSend,
    })
    apps.push(app)
    return app
  }

  const cookies = (token?: string) => (token ? { cookies: { [SESSION_COOKIE]: token } } : {})
  const reminder = (
    app: FastifyInstance,
    method: 'PUT' | 'DELETE',
    body: unknown,
    token?: string,
  ) =>
    app.inject({
      method,
      url: '/api/v1/me/reminder',
      headers: JSON_SAME_ORIGIN,
      payload: JSON.stringify(body),
      ...cookies(token),
    })

  async function guest(app: FastifyInstance): Promise<{ playerId: string; token: string }> {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: JSON_SAME_ORIGIN,
      payload: JSON.stringify({ avatarId: 'default' }),
    })
    expect(res.statusCode).toBe(200)
    const token =
      /^__Host-t10_sid=([A-Za-z0-9_-]{43});/.exec(String(res.headers['set-cookie']))?.[1] ?? ''
    return { playerId: MeResponse.parse(res.json()).playerId, token }
  }

  const post = (app: FastifyInstance, url: string, body: unknown, token: string) =>
    app.inject({
      method: 'POST',
      url,
      headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': randomUUID() },
      payload: JSON.stringify(body),
      ...cookies(token),
    })

  async function finishDaily(app: FastifyInstance, token: string, difficulty: string) {
    const started = await post(app, '/api/v1/rounds', { mode: 'daily', difficulty }, token)
    expect(started.statusCode).toBe(201)
    const { roundId } = RoundView.parse(started.json())
    const done = await post(app, `/api/v1/rounds/${roundId}/actions`, { type: 'FINISH' }, token)
    expect(done.statusCode).toBe(200)
  }

  const rows = async () =>
    (
      await owner.query<{ endpoint: string; hour: number; last_sent_date: string | null }>(
        "select endpoint, hour, to_char(last_sent_date, 'YYYY-MM-DD') as last_sent_date from push_subscription order by endpoint",
      )
    ).rows

  it('is off without VAPID keys: 404 reminders_off, and features say so', async () => {
    const app = await make({})
    expect(Features.parse((await app.inject('/api/v1/features')).json()).reminderKey).toBeNull()
    const a = await guest(app)
    const off = await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 }, a.token)
    expect(off.statusCode).toBe(404)
    expect(off.json()).toMatchObject({ type: 'reminders_off' })
    expect((await reminder(app, 'DELETE', { endpoint: FCM('a') }, a.token)).statusCode).toBe(404)
  })

  it('saves, moves and stops a reminder; only push services; never creates a player', async () => {
    const app = await make()
    expect(Features.parse((await app.inject('/api/v1/features')).json()).reminderKey).toBe(
      VAPID.VAPID_PUBLIC_KEY,
    )
    const none = await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 })
    expect(none.statusCode).toBe(401)
    expect(Number((await owner.query('select count(*) from player')).rows[0]?.count)).toBe(0)

    const a = await guest(app)
    for (const endpoint of [
      'https://evil.example/push',
      'http://fcm.googleapis.com/fcm/send/x',
      'https://fcm.googleapis.com:8443/fcm/send/x',
      'https://fcm.googleapis.com.evil.example/x',
    ]) {
      const bad = await reminder(app, 'PUT', { endpoint, keys, hour: 8 }, a.token)
      expect(bad.statusCode, endpoint).toBe(422)
    }
    expect(await rows()).toEqual([])

    expect(
      (await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 }, a.token)).statusCode,
    ).toBe(204)
    expect(
      (await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 19 }, a.token)).statusCode,
    ).toBe(204)
    expect(await rows()).toEqual([{ endpoint: FCM('a'), hour: 19, last_sent_date: null }])

    // Another player can't stop someone else's reminder.
    const b = await guest(app)
    expect((await reminder(app, 'DELETE', { endpoint: FCM('a') }, b.token)).statusCode).toBe(204)
    expect(await rows()).toHaveLength(1)
    expect((await reminder(app, 'DELETE', { endpoint: FCM('a') }, a.token)).statusCode).toBe(204)
    expect(await rows()).toEqual([])
  })

  it('keeps at most five browsers per player, newest first', async () => {
    const app = await make()
    const a = await guest(app)
    for (let i = 0; i < 7; i++) {
      now = T0 + i * 1000
      await reminder(app, 'PUT', { endpoint: FCM(`b${i}`), keys, hour: 8 }, a.token)
    }
    expect((await rows()).map((r) => r.endpoint)).toEqual([2, 3, 4, 5, 6].map((i) => FCM(`b${i}`)))
  })

  it('the hourly job reminds at the chosen London hour, once a day, not after the Daily, and drops a gone browser', async () => {
    const app = await make()
    const a = await guest(app)
    const b = await guest(app)
    await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 }, a.token)
    await reminder(app, 'PUT', { endpoint: FCM('b'), keys, hour: 8 }, b.token)
    await reminder(app, 'PUT', { endpoint: FCM('later'), keys, hour: 19 }, b.token)
    // b has finished today's Daily: no reminder, but the day is marked.
    for (const difficulty of ['easy', 'medium', 'hard']) await finishDaily(app, b.token, difficulty)

    expect(await sendDueReminders(appDb.db, now, pushSend)).toEqual({
      sent: 1,
      gone: 0,
      failed: 0,
      skipped: 1,
    })
    expect(sent).toEqual([FCM('a')])
    // A retried job the same day sends nothing again.
    expect((await sendDueReminders(appDb.db, now + 60_000, pushSend)).sent).toBe(0)

    // Next day at 08:xx London, a's browser has unsubscribed: the row goes.
    sent.length = 0
    outcome = 'gone'
    const next = T0 + 86_400_000
    expect((await sendDueReminders(appDb.db, next, pushSend)).gone).toBe(2)
    expect((await rows()).map((r) => r.endpoint)).toEqual([FCM('later')])
  })

  it('a new hour, or saving again, never makes a second reminder in one day', async () => {
    const app = await make()
    const a = await guest(app)
    await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 }, a.token)
    expect((await sendDueReminders(appDb.db, now, pushSend)).sent).toBe(1)
    await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 9 }, a.token)
    expect((await sendDueReminders(appDb.db, now + 3_600_000, pushSend)).sent).toBe(0)
    expect((await sendDueReminders(appDb.db, now + 25 * 3_600_000, pushSend)).sent).toBe(1)
  })

  it('goes by the progress of whoever saved it last, and says how many levels are left', async () => {
    const app = await make()
    const a = await guest(app)
    const b = await guest(app)
    await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 }, a.token)
    // The same browser, now signed in as b, who has played one level.
    await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 }, b.token)
    await finishDaily(app, b.token, 'easy')
    expect((await sendDueReminders(appDb.db, now, pushSend)).sent).toBe(1)
    await finishDaily(app, b.token, 'medium')
    await reminder(app, 'PUT', { endpoint: FCM('b'), keys, hour: 8 }, b.token)
    expect((await sendDueReminders(appDb.db, now, pushSend)).sent).toBe(1)
    expect(bodies).toEqual([
      expect.stringMatching(/^You have 2 levels left to play\./),
      expect.stringMatching(/^You have 1 level left to play\./),
    ])
  })

  it('expires at midnight, when the questions it is about go', async () => {
    const app = await make()
    const a = await guest(app)
    await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 22 }, a.token)
    await sendDueReminders(appDb.db, Date.parse(`${TODAY}T22:00:00Z`), pushSend)
    expect(ttls).toEqual([2 * 3600])
  })

  it('two jobs running at once send one reminder', async () => {
    const app = await make()
    const a = await guest(app)
    // The second job starts, and sends to everyone it can, while the first is on its first push.
    for (const id of ['a', 'b', 'c'])
      await reminder(app, 'PUT', { endpoint: FCM(id), keys, hour: 8 }, a.token)
    let second: Promise<unknown> | undefined
    const slow: PushSend = async (sub, payload, ttl) => {
      await (second ??= sendDueReminders(appDb.db, now, pushSend))
      return pushSend(sub, payload, ttl)
    }
    await sendDueReminders(appDb.db, now, slow)
    expect([...sent].sort()).toEqual(['a', 'b', 'c'].map(FCM))
  })

  it('a player deleted takes their reminders with them', async () => {
    const app = await make()
    const a = await guest(app)
    await reminder(app, 'PUT', { endpoint: FCM('a'), keys, hour: 8 }, a.token)
    await owner.query('delete from player where id = $1', [a.playerId])
    expect(await rows()).toEqual([])
  })
})
