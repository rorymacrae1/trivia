import { and, eq, gt, isNull } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { MeResponse, PlayerExport, ProfileUpdateRequest } from '@t10/contracts'
import type { Clock } from '../../platform/clock'
import { hostCookie, readCookie } from '../../platform/cookies'
import type { Database } from '../../platform/db'
import { uuidv7 } from '../../platform/ids'
import type { PlayerOwnedTable } from '../../platform/playerData'
import { ProblemError } from '../../platform/problem'
import type { KeyedRateLimitCheck, RateLimitCheck } from '../../platform/rateLimit'
import { player, playerProfile, playerSession } from './tables'
import { isUsernameDisallowed } from './usernamePolicy'
import {
  generatePlayerCode,
  generateUsername,
  hashSessionToken,
  isWellFormedToken,
  newSessionToken,
} from './tokens'

export const SESSION_COOKIE = '__Host-t10_sid'
const DAY_MS = 86_400_000
/** Sliding idle lifetime; also the 400-day cap browsers apply to cookies (RFC 6265bis). Never extended past it. */
export const SESSION_IDLE_MS = 400 * DAY_MS
/** A used session is re-issued (cookie and expires_at) at most once per this interval. */
export const SESSION_REFRESH_AFTER_MS = DAY_MS

export interface SessionContext {
  playerId: string
  sessionId: string
}

export interface IdentityDeps {
  database: Database | null
  clock: Clock
  pepper: string
  guestCreateLimit: RateLimitCheck
  profileUpdateLimit: KeyedRateLimitCheck
  /** Every player-owned table (src/playerData.ts), read by the export. */
  playerData: readonly PlayerOwnedTable[]
}

export interface Identity {
  /** The current session, or null. Never creates a player. Refreshes a session older than a day. */
  currentSession(request: FastifyRequest, reply: FastifyReply): Promise<SessionContext | null>
  /** For state-changing endpoints only (ADR-0009 §1): the current session, or a new guest + session + cookie. */
  ensurePlayer(request: FastifyRequest, reply: FastifyReply): Promise<SessionContext>
  me(playerId: string): Promise<MeResponse | null>
  /** Revokes the current session, if any, and clears the cookie. */
  logout(request: FastifyRequest, reply: FastifyReply): Promise<void>
  /** A write: creates a guest when there is no session (ADR-0009 §1). */
  updateProfile(
    request: FastifyRequest,
    reply: FastifyReply,
    update: ProfileUpdateRequest,
  ): Promise<MeResponse>
  /** Every player-owned row, from one snapshot. */
  exportData(playerId: string): Promise<PlayerExport>
  /** Hard-deletes the current player (cascading to every owned row) and clears the cookie. Idempotent. */
  deletePlayer(request: FastifyRequest, reply: FastifyReply): Promise<void>
}

const UNIQUE_VIOLATION = '23505'
const isUniqueViolation = (err: unknown): boolean =>
  (err as { code?: string }).code === UNIQUE_VIOLATION ||
  (err as { cause?: { code?: string } }).cause?.code === UNIQUE_VIOLATION

// The session cookie is the only cookie, so the last decision (clear, then a new guest) replaces earlier ones.
function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.removeHeader('set-cookie')
  reply.header(
    'set-cookie',
    hostCookie(SESSION_COOKIE, token, { maxAgeSeconds: SESSION_IDLE_MS / 1000 }),
  )
}

function clearSessionCookie(reply: FastifyReply): void {
  reply.removeHeader('set-cookie')
  reply.header('set-cookie', hostCookie(SESSION_COOKIE, '', { maxAgeSeconds: 0 }))
}

export function createIdentity({
  database,
  clock,
  pepper,
  guestCreateLimit,
  profileUpdateLimit,
  playerData,
}: IdentityDeps): Identity {
  const resolved = new WeakMap<FastifyRequest, Promise<SessionContext | null>>()

  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  async function lookup(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<SessionContext | null> {
    const token = readCookie(request.headers.cookie, SESSION_COOKIE)
    if (token === undefined) return null
    if (!isWellFormedToken(token)) {
      clearSessionCookie(reply)
      return null
    }
    const now = new Date(clock.now())
    const [row] = await db()
      .select({
        id: playerSession.id,
        playerId: playerSession.playerId,
        lastUsedAt: playerSession.lastUsedAt,
      })
      .from(playerSession)
      .where(
        and(
          eq(playerSession.tokenHash, hashSessionToken(pepper, token)),
          isNull(playerSession.revokedAt),
          gt(playerSession.expiresAt, now),
          eq(playerSession.transport, 'cookie'),
        ),
      )
      .limit(1)
    if (!row) {
      // Expired, revoked or unknown: the caller is a new guest; drop the dead cookie.
      clearSessionCookie(reply)
      return null
    }
    if (now.getTime() - row.lastUsedAt.getTime() >= SESSION_REFRESH_AFTER_MS) {
      await db().transaction(async (tx) => {
        await tx
          .update(playerSession)
          .set({ lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_IDLE_MS) })
          .where(eq(playerSession.id, row.id))
        await tx.update(player).set({ lastSeenAt: now }).where(eq(player.id, row.playerId))
      })
      setSessionCookie(reply, token)
    }
    return { playerId: row.playerId, sessionId: row.id }
  }

  function currentSession(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<SessionContext | null> {
    let pending = resolved.get(request)
    if (!pending) {
      pending = lookup(request, reply)
      resolved.set(request, pending)
    }
    return pending
  }

  async function createGuest(): Promise<{ session: SessionContext; token: string }> {
    for (let attempt = 1; ; attempt++) {
      const now = new Date(clock.now())
      const playerId = uuidv7(now.getTime())
      const sessionId = uuidv7(now.getTime())
      const token = newSessionToken()
      try {
        await db().transaction(async (tx) => {
          await tx
            .insert(player)
            .values({ id: playerId, kind: 'guest', createdAt: now, lastSeenAt: now })
          await tx.insert(playerProfile).values({
            playerId,
            username: generateUsername(),
            playerCode: generatePlayerCode(),
            updatedAt: now,
          })
          await tx.insert(playerSession).values({
            id: sessionId,
            playerId,
            tokenHash: hashSessionToken(pepper, token),
            transport: 'cookie',
            client: 'web',
            createdAt: now,
            lastUsedAt: now,
            expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
          })
        })
        return { session: { playerId, sessionId }, token }
      } catch (err) {
        // A generated username or player code collided; generate new ones.
        if (attempt >= 5 || !isUniqueViolation(err)) throw err
      }
    }
  }

  async function ensurePlayer(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<SessionContext> {
    const existing = await currentSession(request, reply)
    if (existing) return existing
    await guestCreateLimit(request)
    const { session, token } = await createGuest()
    setSessionCookie(reply, token)
    resolved.set(request, Promise.resolve(session))
    request.log.info({ playerId: session.playerId }, 'guest created')
    return session
  }

  async function me(playerId: string): Promise<MeResponse | null> {
    const [row] = await db()
      .select({
        playerId: player.id,
        kind: player.kind,
        username: playerProfile.username,
        playerCode: playerProfile.playerCode,
        avatarId: playerProfile.avatarId,
      })
      .from(player)
      .innerJoin(playerProfile, eq(playerProfile.playerId, player.id))
      .where(eq(player.id, playerId))
      .limit(1)
    if (!row) return null
    return {
      playerId: row.playerId,
      kind: row.kind === 'registered' ? 'registered' : 'guest',
      profile: { username: row.username, playerCode: row.playerCode, avatarId: row.avatarId },
      streak: null,
    }
  }

  async function logout(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const token = readCookie(request.headers.cookie, SESSION_COOKIE)
    if (token !== undefined && isWellFormedToken(token)) {
      await db()
        .update(playerSession)
        .set({ revokedAt: new Date(clock.now()) })
        .where(
          and(
            eq(playerSession.tokenHash, hashSessionToken(pepper, token)),
            isNull(playerSession.revokedAt),
          ),
        )
    }
    resolved.set(request, Promise.resolve(null))
    clearSessionCookie(reply)
  }

  async function updateProfile(
    request: FastifyRequest,
    reply: FastifyReply,
    update: ProfileUpdateRequest,
  ): Promise<MeResponse> {
    // Checked before ensurePlayer, so a refused name never creates a guest.
    if (update.username !== undefined && isUsernameDisallowed(update.username)) {
      throw new ProblemError(
        422,
        'username_not_allowed',
        'Username not allowed',
        'Choose a different username.',
      )
    }
    const session = await ensurePlayer(request, reply)
    await profileUpdateLimit(request, `player:${session.playerId}`)
    try {
      const updated = await db()
        .update(playerProfile)
        .set({
          ...(update.username !== undefined ? { username: update.username } : {}),
          ...(update.avatarId !== undefined ? { avatarId: update.avatarId } : {}),
          updatedAt: new Date(clock.now()),
        })
        .where(eq(playerProfile.playerId, session.playerId))
        .returning({ playerId: playerProfile.playerId })
      if (updated.length === 0) throw new ProblemError(404, 'player_not_found', 'Player not found')
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ProblemError(
          409,
          'username_taken',
          'Username taken',
          'Choose a different username.',
        )
      }
      throw err
    }
    const result = await me(session.playerId)
    if (!result) throw new ProblemError(404, 'player_not_found', 'Player not found')
    return result
  }

  async function exportData(playerId: string): Promise<PlayerExport> {
    const tables = await db().transaction(
      async (tx) => {
        const entries = []
        for (const owned of playerData)
          entries.push([owned.name, await owned.rows(tx, playerId)] as const)
        return Object.fromEntries(entries)
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
    return {
      format: 't10-export-v1',
      exportedAt: new Date(clock.now()).toISOString(),
      playerId,
      tables,
    }
  }

  async function deletePlayer(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const session = await currentSession(request, reply)
    if (session) {
      // One statement, one transaction: every owned table cascades from player (fitness-tested).
      await db().delete(player).where(eq(player.id, session.playerId))
      request.log.info({ playerId: session.playerId }, 'player deleted')
    }
    resolved.set(request, Promise.resolve(null))
    clearSessionCookie(reply)
  }

  return { currentSession, ensurePlayer, me, logout, updateProfile, exportData, deletePlayer }
}
