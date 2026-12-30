import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { MeResponse, PlayerExport, Problem } from '@t10/contracts'
import { buildApp } from '../../src/app'
import { loadConfig } from '../../src/platform/config'
import { createDatabase, type Database } from '../../src/platform/db'
import { runMigrations } from '../../src/platform/migrate'
import { PLAYER_DATA } from '../../src/playerData'
import {
  SESSION_COOKIE,
  deleteExpiredSessions,
  deleteInactiveGuests,
  type RetentionPolicy,
} from '../../src/modules/identity'
import { seedRoundContent } from './fixtures'

const MADE_UP = /^[A-Z][a-z]+[A-Z][a-z]+\d{2,4}$/
const templateUrl = inject('databaseUrl')

const T0 = Date.parse('2026-12-09T10:00:00Z')
const DAY = 86_400_000
const PEPPER = 'integration-test-pepper-0123456789abcdef'
const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const SAME_ORIGIN = { 'sec-fetch-site': 'same-origin' }
const CLEARED = `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`
const POLICY: RetentionPolicy = { sessionGraceDays: 1, inactiveGuestDays: 400, batchSize: 1000 }

interface PlayerFk {
  table: string
  column: string
  onDelete: string
}

describe.skipIf(templateUrl === null)(
  'profile, export, deletion and retention (Postgres, as t10_app)',
  () => {
    let admin: pg.Client
    let owner: pg.Client
    let dbName: string
    let role: string
    let appUrl: string
    let appDb: Database
    let now = T0
    const apps: FastifyInstance[] = []

    beforeAll(async () => {
      const suffix = randomUUID().replaceAll('-', '')
      dbName = `privacy_${suffix}`
      role = `t10_app_pv_${suffix.slice(0, 12)}`
      admin = new pg.Client({ connectionString: templateUrl ?? undefined })
      await admin.connect()
      await admin.query(`create database ${dbName}`)
      const url = new URL(templateUrl ?? '')
      url.pathname = `/${dbName}`
      await runMigrations(url.toString())
      owner = new pg.Client({ connectionString: url.toString() })
      await owner.connect()
      // Migrations create round_action partitions from the real date; the tests play on the fixed date T0.
      await owner.query('select t10_create_round_action_partitions($1, 3)', [
        new Date(T0 - 7 * 86_400_000),
      ])
      const ownerDb = createDatabase({ url: url.toString(), poolMax: 1 })
      await seedRoundContent(ownerDb.db, '2026-12-09')
      await ownerDb.pool.end()
      await admin.query(`create role ${role} login password 'it-only' in role t10_app`)
      url.username = role
      url.password = 'it-only'
      appUrl = url.toString()
      appDb = createDatabase({ url: appUrl, poolMax: 2 })
    })

    afterEach(async () => {
      await Promise.all(apps.splice(0).map((a) => a.close()))
      await owner.query('truncate player cascade')
      now = T0
    })

    afterAll(async () => {
      await appDb.pool.end()
      await owner.end()
      await admin.query(`drop database ${dbName} with (force)`)
      await admin.query(`drop role ${role}`)
      await admin.end()
    })

    async function make(env: Record<string, string> = {}): Promise<FastifyInstance> {
      const app = await buildApp({
        config: loadConfig({
          NODE_ENV: 'test',
          // Background tickers off: tests drive sweeps and job passes directly.
          ROUND_SWEEP_INTERVAL_MS: '0',
          JOB_POLL_INTERVAL_MS: '0',
          DATABASE_URL: appUrl,
          SESSION_TOKEN_PEPPER: PEPPER,
          ...env,
        }),
        clock: { now: () => now },
        logger: false,
      })
      apps.push(app)
      return app
    }

    const cookies = (token?: string) => (token ? { cookies: { [SESSION_COOKIE]: token } } : {})
    const patchProfile = (
      app: FastifyInstance,
      body: unknown,
      token?: string,
      remoteAddress?: string,
    ) =>
      app.inject({
        method: 'PATCH',
        url: '/api/v1/me/profile',
        headers: JSON_SAME_ORIGIN,
        payload: JSON.stringify(body),
        ...cookies(token),
        ...(remoteAddress ? { remoteAddress } : {}),
      })
    const shuffle = (app: FastifyInstance, token: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/me/name',
        headers: JSON_SAME_ORIGIN,
        payload: '{}',
        ...cookies(token),
      })
    const nameOf = async (app: FastifyInstance, token: string) =>
      MeResponse.parse((await getMe(app, token)).json()).profile.username
    const exportMe = (app: FastifyInstance, token?: string) =>
      app.inject({ method: 'GET', url: '/api/v1/me/export', ...cookies(token) })
    const deleteMe = (app: FastifyInstance, token?: string) =>
      app.inject({ method: 'DELETE', url: '/api/v1/me', headers: SAME_ORIGIN, ...cookies(token) })
    const getMe = (app: FastifyInstance, token?: string) =>
      app.inject({ method: 'GET', url: '/api/v1/me', ...cookies(token) })

    function tokenOf(res: { headers: Record<string, unknown> }): string {
      const match = /^__Host-t10_sid=([A-Za-z0-9_-]{43});/.exec(String(res.headers['set-cookie']))
      expect(match).not.toBeNull()
      return match?.[1] ?? ''
    }

    /** A new guest (via the profile write); returns its id and token. */
    async function guest(
      app: FastifyInstance,
      remoteAddress = '127.0.0.1',
    ): Promise<{ playerId: string; token: string }> {
      const res = await patchProfile(app, { avatarId: 'default' }, undefined, remoteAddress)
      expect(res.statusCode).toBe(200)
      return { playerId: MeResponse.parse(res.json()).playerId, token: tokenOf(res) }
    }

    /**
     * A finished Daily through the API: round, questions, answers, daily_attempt, round_action, and the
     * daily_progress and player_streak rows its finalisation writes (M5e).
     */
    async function dailyRound(app: FastifyInstance, token: string): Promise<void> {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/rounds',
        headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': randomUUID() },
        payload: JSON.stringify({ mode: 'daily', difficulty: 'easy' }),
        ...cookies(token),
      })
      expect(res.statusCode).toBe(201)
      const finish = await app.inject({
        method: 'POST',
        url: `/api/v1/rounds/${(res.json() as { roundId: string }).roundId}/actions`,
        headers: { ...JSON_SAME_ORIGIN, 'idempotency-key': randomUUID() },
        payload: JSON.stringify({ type: 'FINISH' }),
        ...cookies(token),
      })
      expect(finish.statusCode).toBe(200)
      // round_action is written by the action endpoint (M5d part 2); one row proves delete and export cover it.
      await owner.query(
        `insert into round_action (round_id, idempotency_key, type, position, request_hash, received_at, outcome)
       values ($1, $2, 'SKIP', 0, decode(repeat('ab', 32), 'hex'), now(), 'applied')`,
        [(res.json() as { roundId: string }).roundId, randomUUID()],
      )
    }

    /** Every FK in the database that points at player(id), from the catalog. */
    async function playerFks(): Promise<PlayerFk[]> {
      const { rows } = await owner.query<PlayerFk>(`
      select c.conrelid::regclass::text as table, a.attname as column,
             case c.confdeltype when 'c' then 'cascade' when 'r' then 'restrict' when 'n' then 'set null'
                                when 'd' then 'set default' else 'no action' end as "onDelete"
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.confrelid = 'public.player'::regclass`)
      return rows
    }

    /**
     * Rows owned by `playerId` per table, counted by the owner role: direct FKs from the catalog, and tables owned
     * through `round` by `roundIds` (pass the ids captured before a deletion; the catalog fitness test keeps this list honest).
     */
    async function ownedCounts(
      playerId: string,
      roundIds?: string[],
    ): Promise<Record<string, number>> {
      const counts: Record<string, number> = {}
      const { rows } = await owner.query<{ n: number }>(
        'select count(*)::int as n from player where id = $1',
        [playerId],
      )
      counts.player = rows[0]?.n ?? -1
      for (const fk of await playerFks()) {
        const res = await owner.query<{ n: number }>(
          `select count(*)::int as n from "${fk.table}" where "${fk.column}" = $1`,
          [playerId],
        )
        counts[fk.table] = (counts[fk.table] ?? 0) + (res.rows[0]?.n ?? 0)
      }
      // Owned through league_player, by the same player id.
      const places = await owner.query<{ n: number }>(
        'select count(*)::int as n from league_member where player_id = $1',
        [playerId],
      )
      counts.league_member = places.rows[0]?.n ?? -1
      const ids = roundIds ?? (await roundIdsOf(playerId))
      for (const table of ['round_question', 'round_answer', 'round_action']) {
        const res = await owner.query<{ n: number }>(
          `select count(*)::int as n from ${table} where round_id = any($1::uuid[])`,
          [ids],
        )
        counts[table] = res.rows[0]?.n ?? -1
      }
      return counts
    }

    async function roundIdsOf(playerId: string): Promise<string[]> {
      const { rows } = await owner.query<{ id: string }>(
        'select id from round where player_id = $1',
        [playerId],
      )
      return rows.map((r) => r.id)
    }

    describe('registry fitness (catalog)', () => {
      it('every table referencing player, directly or through an owned table, is registered and cascades', async () => {
        // Partitions (round_action_pYYYYMMDD) inherit their parent's FKs; the parent is what is registered.
        const { rows } = await owner.query<{ table: string; target: string; onDelete: string }>(`
        with recursive owned(rel) as (
          select 'public.player'::regclass
          union
          select c.conrelid from pg_constraint c join owned o on c.confrelid = o.rel
          join pg_class r on r.oid = c.conrelid where c.contype = 'f' and not r.relispartition
        )
        select c.conrelid::regclass::text as table, c.confrelid::regclass::text as target, c.confdeltype::text as "onDelete"
        from pg_constraint c join owned o on c.confrelid = o.rel join pg_class r on r.oid = c.conrelid
        where c.contype = 'f' and not r.relispartition`)
        expect(rows.length).toBeGreaterThan(0)
        for (const r of rows) expect(r.onDelete, `${r.table} → ${r.target}`).toBe('c')
        const owned = new Set(['player', ...rows.map((r) => r.table)])
        expect(PLAYER_DATA.map((t) => t.name).sort()).toEqual([...owned].sort())
      })
    })

    describe('PATCH /api/v1/me/profile', () => {
      it('refuses a typed name and keeps the made-up one', async () => {
        const app = await make()
        const { token } = await guest(app)
        const before = await nameOf(app, token)
        expect((await patchProfile(app, { username: 'Quiz_Fox_7' }, token)).statusCode).toBe(400)
        expect(await nameOf(app, token)).toBe(before)
      })

      it('rate limit is per player → 429 with Retry-After; another player is unaffected', async () => {
        const app = await make({ RATE_LIMIT_PROFILE_UPDATE_PER_HOUR: '2' })
        const a = await guest(app) // 1st update for a
        const b = await guest(app)
        expect((await patchProfile(app, { avatarId: 'default' }, a.token)).statusCode).toBe(200)
        const limited = await patchProfile(app, { avatarId: 'default' }, a.token)
        expect(limited.statusCode).toBe(429)
        expect(Problem.parse(limited.json()).type).toBe('rate_limited')
        expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
        expect((await patchProfile(app, { avatarId: 'default' }, b.token)).statusCode).toBe(200)
      })
    })

    describe('POST /api/v1/me/name (ADR-0031)', () => {
      it('gives the session player another made-up name, and nobody else', async () => {
        const app = await make()
        const { playerId, token } = await guest(app)
        const other = await guest(app)
        const [before, others] = [await nameOf(app, token), await nameOf(app, other.token)]
        now = T0 + 1000
        const res = await shuffle(app, token)
        expect(res.statusCode).toBe(200)
        expect(res.headers['cache-control']).toBe('no-store')
        const { username } = MeResponse.parse(res.json()).profile
        expect(username).toMatch(MADE_UP)
        expect(username).not.toBe(before)
        expect(await nameOf(app, token)).toBe(username)
        expect(await nameOf(app, other.token)).toBe(others)
        const { rows } = await owner.query<{ updated_at: Date }>(
          'select updated_at from player_profile where player_id = $1',
          [playerId],
        )
        expect(rows[0]?.updated_at.getTime()).toBe(now)
      })

      it('has a limit per player → 429', async () => {
        const app = await make({ RATE_LIMIT_PROFILE_UPDATE_PER_HOUR: '2' })
        const { token } = await guest(app) // 1st update
        expect((await shuffle(app, token)).statusCode).toBe(200)
        expect((await shuffle(app, token)).statusCode).toBe(429)
      })

      it('the migration replaces typed names only', async () => {
        const app = await make()
        const typed = await guest(app)
        const lookalike = await guest(app, '10.0.0.2')
        const madeUp = await guest(app, '10.0.0.3')
        const rename = (id: string, name: string) =>
          owner.query('update player_profile set username = $2 where player_id = $1', [id, name])
        await rename(typed.playerId, 'Quiz_Rory')
        await rename(lookalike.playerId, 'braveotter42')
        const kept = await nameOf(app, madeUp.token)
        const sql = await readFile(
          fileURLToPath(new URL('../../migrations/0029_generated_names.sql', import.meta.url)),
          'utf8',
        )
        await owner.query(sql)
        expect(await nameOf(app, typed.token)).toMatch(MADE_UP)
        expect(await nameOf(app, lookalike.token)).toMatch(MADE_UP)
        expect(await nameOf(app, madeUp.token)).toBe(kept)
      })
    })

    describe('GET /api/v1/me/export', () => {
      it('needs a session and never creates a player', async () => {
        const app = await make()
        const res = await exportMe(app)
        expect(res.statusCode).toBe(401)
        expect(Problem.parse(res.json()).type).toBe('no_session')
        expect((await exportMe(app, 'A'.repeat(43))).statusCode).toBe(401)
        const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from player')
        expect(rows[0]?.n).toBe(0)
      })

      it('contains every row the player owns in every registered table, and nobody else’s', async () => {
        const app = await make()
        const me = await guest(app)
        const other = await guest(app, '10.0.0.2')
        // A second browser for the same player: a second session row.
        await owner.query(
          `insert into player_session (id, player_id, token_hash, created_at, last_used_at, expires_at)
         values ($1, $2, decode(repeat('ab', 32), 'hex'), $3, $3, $4)`,
          [randomUUID(), me.playerId, new Date(T0), new Date(T0 + DAY)],
        )
        const res = await exportMe(app, me.token)
        expect(res.statusCode).toBe(200)
        expect(res.headers['cache-control']).toBe('no-store')
        expect(res.headers['content-disposition']).toMatch(/^attachment;/)
        const body = PlayerExport.parse(res.json())
        expect(body).toMatchObject({
          format: 't10-export-v1',
          playerId: me.playerId,
          exportedAt: new Date(T0).toISOString(),
        })

        expect(Object.keys(body.tables).sort()).toEqual(PLAYER_DATA.map((t) => t.name).sort())
        const expected = await ownedCounts(me.playerId)
        for (const [table, n] of Object.entries(expected))
          expect(body.tables[table], table).toHaveLength(n)
        expect(body.tables.player_session).toHaveLength(2)

        const text = res.body
        expect(text).not.toContain(other.playerId)
        expect(text).not.toContain('token_hash')
        expect(body.tables.player_profile?.[0]).toMatchObject({
          player_id: me.playerId,
          avatar_id: 'default',
        })
        expect(body.tables.player?.[0]).toMatchObject({
          id: me.playerId,
          kind: 'guest',
          created_at: new Date(T0).toISOString(),
        })
      })
    })

    describe('DELETE /api/v1/me', () => {
      it('erases every owned row in every table, clears the cookie, leaves others alone, and is idempotent', async () => {
        const app = await make()
        const me = await guest(app)
        const other = await guest(app, '10.0.0.2')
        const secondBrowser = await owner.query<{ id: string }>(
          `insert into player_session (id, player_id, token_hash, created_at, last_used_at, expires_at)
         values ($1, $2, decode(repeat('cd', 32), 'hex'), $3, $3, $4) returning id`,
          [randomUUID(), me.playerId, new Date(T0), new Date(T0 + DAY)],
        )
        expect(secondBrowser.rows).toHaveLength(1)
        await dailyRound(app, me.token)
        await dailyRound(app, other.token)
        // Sign-in and a league place (ADR-0019), whose flows have their own tests.
        const at = new Date(T0)
        const [week, group] = ['2026-12-07', randomUUID()]
        await owner.query(`insert into account values ('google', 'subject-1', $1, $2, $2)`, [
          me.playerId,
          at,
        ])
        await owner.query(`insert into league_player values ($1, 'bronze', $2, $3, $3)`, [
          me.playerId,
          week,
          at,
        ])
        await owner.query('insert into league_week values ($1) on conflict do nothing', [week])
        await owner.query(`insert into league_group values ($1, $2, 'bronze', $3)`, [
          group,
          week,
          at,
        ])
        await owner.query('insert into league_member values ($1, $2, $3, $4)', [
          me.playerId,
          week,
          group,
          at,
        ])
        await owner.query('insert into league_win values ($1, $2, $3)', [me.playerId, week, at])
        // An achievement (ADR-0045).
        await owner.query(`insert into player_achievement values ($1, 'ten-pointer', $2)`, [
          me.playerId,
          at,
        ])
        await owner.query(`insert into player_shown_medals values ($1, '{film}')`, [me.playerId])
        // A private league (ADR-0040).
        const privateId = randomUUID()
        await owner.query(
          `insert into private_league values ($1, 'Happy Otters', '22223333', $2)`,
          [privateId, at],
        )
        await owner.query(
          `insert into private_league_member (id, league_id, player_id, joined_date) values ($1, $2, $3, $4)`,
          [randomUUID(), privateId, me.playerId, week],
        )
        // A reported name (ADR-0041), whose flow has its own tests.
        await owner.query(`insert into name_report values ($1, 'rudename', $2)`, [me.playerId, at])
        // A daily reminder (ADR-0028), whose flow has its own tests.
        for (const [who, id] of [
          [me.playerId, 'me'],
          [other.playerId, 'other'],
        ])
          await owner.query(
            `insert into push_subscription (endpoint, player_id, p256dh, auth, hour, created_at)
             values ($1, $2, 'p', 'a', 8, $3)`,
            [`https://fcm.googleapis.com/fcm/send/${id}`, who, at],
          )
        const before = await ownedCounts(me.playerId)
        expect(Object.values(before).every((n) => n >= 1)).toBe(true)
        const myRounds = await roundIdsOf(me.playerId)
        const otherBefore = await ownedCounts(other.playerId)

        const res = await deleteMe(app, me.token)
        expect(res.statusCode).toBe(204)
        expect(res.headers['set-cookie']).toBe(CLEARED)

        const after = await ownedCounts(me.playerId, myRounds)
        expect(Object.values(after).every((n) => n === 0)).toBe(true)
        expect(Object.keys(after).sort()).toEqual(PLAYER_DATA.map((t) => t.name).sort())
        for (const owned of PLAYER_DATA)
          expect(await owned.rows(appDb.db, me.playerId), owned.name).toEqual([])
        expect(await ownedCounts(other.playerId)).toEqual(otherBefore)

        const again = await deleteMe(app, me.token)
        expect(again.statusCode).toBe(204)
        expect(again.headers['set-cookie']).toBe(CLEARED)
        expect(await ownedCounts(other.playerId)).toEqual(otherBefore)
      })

      it('a stale cookie cannot resurrect the deleted player', async () => {
        const app = await make()
        const me = await guest(app)
        const gone = await nameOf(app, me.token)
        expect((await deleteMe(app, me.token)).statusCode).toBe(204)

        const read = await getMe(app, me.token)
        expect(read.statusCode).toBe(204)
        expect(read.headers['set-cookie']).toBe(CLEARED)
        expect((await exportMe(app, me.token)).statusCode).toBe(401)

        // A write with the stale cookie is a brand-new guest; the old id and name stay gone.
        const write = await patchProfile(app, { avatarId: 'default' }, me.token)
        expect(write.statusCode).toBe(200)
        const fresh = MeResponse.parse(write.json())
        expect(fresh.playerId).not.toBe(me.playerId)
        expect(fresh.profile.username).not.toBe(gone)
        expect(tokenOf(write)).not.toBe(me.token)
        expect(Object.values(await ownedCounts(me.playerId)).every((n) => n === 0)).toBe(true)
      })

      it('without a session: 204, cleared cookie, nothing deleted, nothing created', async () => {
        const app = await make()
        const other = await guest(app)
        const res = await deleteMe(app)
        expect(res.statusCode).toBe(204)
        expect(res.headers['set-cookie']).toBe(CLEARED)
        const { rows } = await owner.query<{ id: string }>('select id from player')
        expect(rows).toEqual([{ id: other.playerId }])
      })
    })

    describe('retention (ADR-0009 §7), run as t10_app', () => {
      async function sessionsOf(playerId: string): Promise<number> {
        const { rows } = await owner.query<{ n: number }>(
          'select count(*)::int as n from player_session where player_id = $1',
          [playerId],
        )
        return rows[0]?.n ?? -1
      }

      it('deletes sessions expired or revoked more than a day ago; keeps live and recent ones', async () => {
        const app = await make()
        const live = await guest(app, '10.0.0.1')
        const expiredLongAgo = await guest(app, '10.0.0.2')
        const expiredRecently = await guest(app, '10.0.0.3')
        const revokedLongAgo = await guest(app, '10.0.0.4')
        const revokedRecently = await guest(app, '10.0.0.5')
        const at = T0 + 10 * DAY
        const set = (id: string, column: 'expires_at' | 'revoked_at', when: number) =>
          owner.query(`update player_session set ${column} = $2 where player_id = $1`, [
            id,
            new Date(when),
          ])
        await set(expiredLongAgo.playerId, 'expires_at', at - DAY - 1)
        await set(expiredRecently.playerId, 'expires_at', at - DAY + 1)
        await set(revokedLongAgo.playerId, 'revoked_at', at - DAY - 1)
        await set(revokedRecently.playerId, 'revoked_at', at - DAY + 1)

        expect(await deleteExpiredSessions(appDb.db, at, { ...POLICY, batchSize: 1 })).toEqual({
          deleted: 2,
        })
        expect(await sessionsOf(expiredLongAgo.playerId)).toBe(0)
        expect(await sessionsOf(revokedLongAgo.playerId)).toBe(0)
        for (const p of [live, expiredRecently, revokedRecently])
          expect(await sessionsOf(p.playerId)).toBe(1)
        expect(await deleteExpiredSessions(appDb.db, at, POLICY)).toEqual({ deleted: 0 })
        // Session cleanup never deletes players.
        const { rows } = await owner.query<{ n: number }>('select count(*)::int as n from player')
        expect(rows[0]?.n).toBe(5)
      })

      it('honours the configured thresholds, not the defaults', async () => {
        const app = await make()
        const a = await guest(app, '10.0.0.1')
        const b = await guest(app, '10.0.0.2')
        const at = T0 + 450 * DAY
        await owner.query(
          'update player_session set revoked_at = $2, expires_at = $3 where player_id = $1',
          [a.playerId, new Date(at - 2 * DAY), new Date(at + DAY)],
        )
        await owner.query('update player_session set expires_at = $2 where player_id = $1', [
          b.playerId,
          new Date(at - 2 * DAY),
        ])
        const slow: RetentionPolicy = { sessionGraceDays: 3, inactiveGuestDays: 500, batchSize: 10 }
        expect(await deleteExpiredSessions(appDb.db, at, slow)).toEqual({ deleted: 0 })
        expect(await deleteExpiredSessions(appDb.db, at, { ...slow, sessionGraceDays: 0 })).toEqual(
          { deleted: 2 },
        )
        // Both players were last seen 450 days ago and now hold no session.
        expect(await deleteInactiveGuests(appDb.db, at, slow)).toEqual({ deleted: 0 })
        expect(
          await deleteInactiveGuests(appDb.db, at, { ...slow, inactiveGuestDays: 400 }),
        ).toEqual({ deleted: 2 })
      })

      it('deletes guests unused for 400 days with all their rows; keeps recent guests, registered players and live sessions', async () => {
        const app = await make()
        const stale = await guest(app, '10.0.0.1')
        const staleNoSession = await guest(app, '10.0.0.2')
        const registered = await guest(app, '10.0.0.3')
        const liveSession = await guest(app, '10.0.0.4')
        now = T0 + 2 * DAY
        const recent = await guest(app, '10.0.0.5')
        await owner.query(`update player set kind = 'registered' where id = $1`, [
          registered.playerId,
        ])
        await owner.query('delete from player_session where player_id = $1', [
          staleNoSession.playerId,
        ])
        // Inconsistent on purpose: last_seen is old but a session is still valid, so the player is kept.
        await owner.query('update player_session set expires_at = $2 where player_id = $1', [
          liveSession.playerId,
          new Date(T0 + 1000 * DAY),
        ])

        const at = T0 + 401 * DAY
        expect(await deleteInactiveGuests(appDb.db, at, { ...POLICY, batchSize: 1 })).toEqual({
          deleted: 2,
        })
        for (const p of [stale, staleNoSession])
          expect(Object.values(await ownedCounts(p.playerId)).every((n) => n === 0)).toBe(true)
        for (const p of [registered, liveSession, recent])
          expect((await ownedCounts(p.playerId)).player).toBe(1)
        expect(await deleteInactiveGuests(appDb.db, at, POLICY)).toEqual({ deleted: 0 })
      })
    })
  },
)
