import { readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { getTableConfig, PgTable, pgTable, uuid } from 'drizzle-orm/pg-core'
import { is } from 'drizzle-orm'
import { Problem } from '@t10/contracts'
import { buildApp } from '../src/app'
import { loadConfig } from '../src/platform/config'
import { generateOpenApi } from '../src/openapi'
import { PLAYER_DATA } from '../src/playerData'
import { SESSION_COOKIE } from '../src/modules/identity'
import { generateUsername } from '../src/modules/identity/tokens'
import { isUsernameDisallowed } from '../src/modules/identity/usernamePolicy'

const JSON_SAME_ORIGIN = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }
const CLEARED = `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

// No DATABASE_URL: anything that reaches the database answers 503, so other statuses prove the order of checks.
async function make(): Promise<FastifyInstance> {
  app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }), logger: false })
  return app
}

const patch = (
  a: FastifyInstance,
  payload: unknown,
  headers: Record<string, string> = JSON_SAME_ORIGIN,
) =>
  a.inject({
    method: 'PATCH',
    url: '/api/v1/me/profile',
    headers,
    payload: JSON.stringify(payload),
  })

describe('username policy (ADR-0009 §1)', () => {
  it.each([
    ['admin', true],
    ['Admin42', true],
    ['ADM1N', true],
    ['_moderator_', true],
    ['Top10', true],
    ['top10trivia', true],
    ['xxFuCkxx', true],
    ['sh1tlord', true],
    ['BraveOtter42', false],
    ['Grape_Escape', false],
    ['Administrate', false],
  ])('%s → disallowed=%s', (name, expected) => {
    expect(isUsernameDisallowed(name)).toBe(expected)
  })

  it('generated usernames always pass', () => {
    for (let i = 0; i < 1000; i++) expect(isUsernameDisallowed(generateUsername())).toBe(false)
  })
})

describe('PATCH /api/v1/me/profile checks before any write', () => {
  it.each([
    ['too short', { username: 'ab' }],
    ['too long', { username: 'a'.repeat(21) }],
    ['space', { username: 'brave otter' }],
    ['non-ASCII look-alike', { username: 'аdmin' }],
    ['hyphen', { username: 'brave-otter' }],
    ['dot', { username: 'brave.otter' }],
    ['emoji', { username: 'otter🦦🦦' }],
    ['trailing newline', { username: 'BraveOtter\n' }],
    ['wrong type', { username: 12345 }],
    ['null username', { username: null }],
    ['unknown avatar', { avatarId: 'pirate' }],
    ['unknown field', { username: 'BraveOtter1', kind: 'registered' }],
    ['empty body', {}],
  ])('%s → 400 validation_failed, no cookie', async (_name, body) => {
    const res = await patch(await make(), body)
    expect(res.statusCode).toBe(400)
    expect(Problem.parse(res.json()).type).toBe('validation_failed')
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('a reserved username → 422 before a guest could be created', async () => {
    const res = await patch(await make(), { username: 'Admin' })
    expect(res.statusCode).toBe(422)
    expect(Problem.parse(res.json()).type).toBe('username_not_allowed')
    expect(res.headers['set-cookie']).toBeUndefined()
  })

  it('CSRF: cross-site → 403, text/plain → 415', async () => {
    const a = await make()
    expect(
      (
        await patch(
          a,
          { username: 'BraveOtter1' },
          { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
        )
      ).statusCode,
    ).toBe(403)
    expect(
      (
        await patch(
          a,
          { username: 'BraveOtter1' },
          { 'content-type': 'text/plain', 'sec-fetch-site': 'same-origin' },
        )
      ).statusCode,
    ).toBe(415)
  })
})

describe('export and delete without a session', () => {
  it('GET /api/v1/me/export → 401 no_session, no-store', async () => {
    const res = await (await make()).inject({ method: 'GET', url: '/api/v1/me/export' })
    expect(res.statusCode).toBe(401)
    expect(Problem.parse(res.json()).type).toBe('no_session')
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('DELETE /api/v1/me → 204 and a cleared cookie (idempotent), CSRF-checked', async () => {
    const a = await make()
    const ok = await a.inject({
      method: 'DELETE',
      url: '/api/v1/me',
      headers: { 'sec-fetch-site': 'same-origin' },
    })
    expect(ok.statusCode).toBe(204)
    expect(ok.headers['set-cookie']).toBe(CLEARED)
    const cross = await a.inject({
      method: 'DELETE',
      url: '/api/v1/me',
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    expect(cross.statusCode).toBe(403)
    const form = await a.inject({
      method: 'DELETE',
      url: '/api/v1/me',
      headers: { 'content-type': 'text/plain', 'sec-fetch-site': 'same-origin' },
      payload: 'x',
    })
    expect(form.statusCode).toBe(415)
  })
})

describe('OpenAPI problem responses', () => {
  it('every unsafe /api operation documents 403, 415 and 429 as application/problem+json', async () => {
    type Op = {
      responses: Record<
        string,
        { content?: Record<string, unknown>; headers?: Record<string, unknown> }
      >
    }
    const doc = JSON.parse(await generateOpenApi()) as { paths: Record<string, Record<string, Op>> }
    let checked = 0
    for (const [path, ops] of Object.entries(doc.paths)) {
      if (!path.startsWith('/api/')) continue
      for (const [method, op] of Object.entries(ops)) {
        const statuses = method === 'get' ? ['429'] : ['403', '415', '429']
        for (const s of statuses) {
          expect(Object.keys(op.responses[s]?.content ?? {}), `${method} ${path} ${s}`).toEqual([
            'application/problem+json',
          ])
        }
        expect(op.responses['429']?.headers).toHaveProperty('Retry-After')
        checked++
      }
    }
    expect(checked).toBeGreaterThanOrEqual(5)
  })
})

describe('player-owned table registry (fitness, schema metadata)', () => {
  async function allTables(): Promise<PgTable[]> {
    const modulesDir = fileURLToPath(new URL('../src/modules/', import.meta.url))
    const tables: PgTable[] = []
    for (const entry of await readdir(modulesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const files = await readdir(`${modulesDir}${entry.name}`)
      if (!files.includes('tables.ts')) continue
      const mod = (await import(`${modulesDir}${entry.name}/tables.ts`)) as Record<string, unknown>
      for (const value of Object.values(mod)) if (is(value, PgTable)) tables.push(value)
    }
    return tables
  }

  function ownedNames(tables: PgTable[]): string[] {
    const owned = new Set(['player'])
    for (let grew = true; grew;) {
      grew = false
      for (const t of tables) {
        const { name, foreignKeys } = getTableConfig(t)
        for (const fk of foreignKeys) {
          const target = getTableConfig(fk.reference().foreignTable).name
          if (!owned.has(target)) continue
          expect(fk.onDelete, `${name} → ${target} must be ON DELETE CASCADE`).toBe('cascade')
          if (!owned.has(name)) {
            owned.add(name)
            grew = true
          }
        }
      }
    }
    return [...owned].sort()
  }

  it('every table referencing player (directly or through an owned table) is registered and cascades', async () => {
    expect(PLAYER_DATA.map((t) => t.name).sort()).toEqual(ownedNames(await allTables()))
  })

  it('detects a new unregistered table with a player FK, directly and transitively', async () => {
    const { player } = await import('../src/modules/identity/tables')
    const orphan = pgTable('orphan_x', {
      playerId: uuid('player_id')
        .primaryKey()
        .references(() => player.id, { onDelete: 'cascade' }),
    })
    const grandchild = pgTable('grandchild_x', {
      orphanId: uuid('orphan_id').references(() => orphan.playerId, { onDelete: 'cascade' }),
    })
    const names = ownedNames([...(await allTables()), orphan, grandchild])
    expect(names).toEqual(expect.arrayContaining(['orphan_x', 'grandchild_x']))
    expect(PLAYER_DATA.map((t) => t.name).sort()).not.toEqual(names)
  })

  it('detects an owned table whose FK does not cascade', async () => {
    const { player } = await import('../src/modules/identity/tables')
    const bad = pgTable('bad_x', { playerId: uuid('player_id').references(() => player.id) })
    expect(() => ownedNames([bad])).toThrow(/ON DELETE CASCADE/)
  })
})
