import { and, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type {
  MeResponse,
  NameLeague,
  PlayerExport,
  ProfileUpdateRequest,
  SignInMethod,
} from '@t10/contracts'
import type { BotCheck } from '../../platform/botCheck'
import type { Clock } from '../../platform/clock'
import { hostCookie, readCookie } from '../../platform/cookies'
import type { Database, Db } from '../../platform/db'
import { uuidv7 } from '../../platform/ids'
import type { PlayerOwnedTable } from '../../platform/playerData'
import { ProblemError } from '../../platform/problem'
import type { KeyedRateLimitCheck, RateLimitCheck } from '../../platform/rateLimit'
import { generateUsername, isNameDisallowed } from './namePolicy'
import {
  account,
  emailCode,
  nameReport,
  player,
  playerProfile,
  playerSession,
  shownPrivately,
} from './tables'
import { generatePlayerCode, hashSessionToken, isWellFormedToken, newSessionToken } from './tokens'

export const SESSION_COOKIE = '__Host-t10_sid'
const DAY_MS = 86_400_000
/** Sliding idle lifetime; also the 400-day cap browsers apply to cookies (RFC 6265bis). Never extended past it. */
export const SESSION_IDLE_MS = 400 * DAY_MS
/** A used session is re-issued (cookie and expires_at) at most once per this interval. */
export const SESSION_REFRESH_AFTER_MS = DAY_MS

/** After this many reported names in the window, a player keeps to made-up ones until the oldest is past it. */
export const REPORTED_NAMES_MAX = 3
export const REPORTED_NAMES_WINDOW_MS = 90 * DAY_MS

export interface SessionContext {
  playerId: string
  sessionId: string
}

export interface IdentityDeps {
  database: Database | null
  clock: Clock
  pepper: string
  /** ADR-0024 §2: asked before a guest is created. */
  botCheck: BotCheck
  guestCreateLimit: RateLimitCheck
  profileUpdateLimit: KeyedRateLimitCheck
  /** Every player-owned table (src/playerData.ts), read by the export. */
  playerData: readonly PlayerOwnedTable[]
}

/** A login a provider, or a code sent by email, has just proved. */
export interface Login {
  provider: SignInMethod
  subject: string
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
  /** Gives the player another made-up name in one kind of league (ADR-0031, ADR-0042). Needs a session; never creates a player. */
  shuffleName(request: FastifyRequest, reply: FastifyReply, league: NameLeague): Promise<MeResponse>
  /** Saves a name the player typed (ADR-0041). For signed-in players only; the name is checked first. */
  chooseName(
    request: FastifyRequest,
    reply: FastifyReply,
    name: string,
    league: NameLeague,
  ): Promise<MeResponse>
  /**
   * Another player reported this name: its owner gets a made-up one at once, wherever they use it, and can't take it
   * again (ADR-0041). Does nothing when they have already changed it.
   */
  replaceReportedName(playerId: string, name: string): Promise<void>
  /**
   * After a provider has proved who this is (ADR-0019 §2). A new login registers the current guest, keeping its
   * rounds and streak, or creates a player when there is none. A known login signs in to its player; the guest
   * that was here stays as it was and is not merged. Always starts a new session and revokes the old one.
   */
  signIn(request: FastifyRequest, reply: FastifyReply, login: Login): Promise<'linked' | 'existing'>
  /**
   * Adds a proved login to the signed-in player, who must still be `playerId` (ADR-0022 §4). `taken`: it already
   * opens another player. `already`: this player has a login of that provider (one each). Either way nothing
   * changes. The session stays.
   */
  addLogin(
    request: FastifyRequest,
    reply: FastifyReply,
    playerId: string,
    login: Login,
  ): Promise<'added' | 'taken' | 'already'>
  /** Whether the player already has a login of this provider. Asked before a code is spent on adding one. */
  hasLogin(playerId: string, provider: Login['provider']): Promise<boolean>
  /** The current session's player, if registered. Adding a login needs one. */
  registeredPlayer(request: FastifyRequest, reply: FastifyReply): Promise<string | null>
  /** Every player-owned row, from one snapshot. */
  exportData(playerId: string): Promise<PlayerExport>
  /** Hard-deletes the current player (cascading to every owned row) and clears the cookie. Idempotent. */
  deletePlayer(request: FastifyRequest, reply: FastifyReply): Promise<void>
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const UNIQUE_VIOLATION = '23505'
const isUniqueViolation = (err: unknown): boolean =>
  (err as { code?: string }).code === UNIQUE_VIOLATION ||
  (err as { cause?: { code?: string } }).cause?.code === UNIQUE_VIOLATION

/** Sets a cookie, replacing an earlier decision about the same one (clear, then a new guest) and keeping others. */
export function putCookie(
  reply: FastifyReply,
  name: string,
  value: string,
  maxAgeSeconds: number,
): void {
  const before = [reply.getHeader('set-cookie') ?? []].flat().map(String)
  const kept = before.filter((c) => !c.startsWith(`${name}=`))
  const next = hostCookie(name, value, { maxAgeSeconds })
  reply.removeHeader('set-cookie')
  reply.header('set-cookie', kept.length > 0 ? [...kept, next] : next)
}

const setSessionCookie = (reply: FastifyReply, token: string) =>
  putCookie(reply, SESSION_COOKIE, token, SESSION_IDLE_MS / 1000)
const clearSessionCookie = (reply: FastifyReply) => putCookie(reply, SESSION_COOKIE, '', 0)

/** Changing the main league's name keeps the private leagues' as it was, also when it was the same one until now. */
const renamed = (league: NameLeague, name: string): PgUpdateSetSource<typeof playerProfile> =>
  league === 'private' ? { privateName: name } : { username: name, privateName: shownPrivately }

const nameTaken = () => new ProblemError(409, 'username_taken', 'Name taken')
/** Never says which word, and never repeats the name. */
const nameNotAllowed = () => new ProblemError(422, 'name_not_allowed', 'Name not allowed')

export function createIdentity({
  database,
  clock,
  pepper,
  botCheck,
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

  async function insertPlayer(tx: Tx, now: Date, kind: 'guest' | 'registered'): Promise<string> {
    const playerId = uuidv7(now.getTime())
    await tx.insert(player).values({ id: playerId, kind, createdAt: now, lastSeenAt: now })
    await tx.insert(playerProfile).values({
      playerId,
      username: generateUsername(),
      playerCode: generatePlayerCode(),
      updatedAt: now,
    })
    return playerId
  }

  async function insertSession(
    tx: Tx,
    now: Date,
    playerId: string,
  ): Promise<{ session: SessionContext; token: string }> {
    const sessionId = uuidv7(now.getTime())
    const token = newSessionToken()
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
    return { session: { playerId, sessionId }, token }
  }

  /** Runs again when a generated username or player code collided, or another request linked the same login. */
  async function retryCollisions<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await db().transaction(run)
      } catch (err) {
        if (attempt >= 5 || !isUniqueViolation(err)) throw err
      }
    }
  }

  function createGuest(): Promise<{ session: SessionContext; token: string }> {
    return retryCollisions(async (tx) => {
      const now = new Date(clock.now())
      return insertSession(tx, now, await insertPlayer(tx, now, 'guest'))
    })
  }

  async function signIn(
    request: FastifyRequest,
    reply: FastifyReply,
    login: Login,
  ): Promise<'linked' | 'existing'> {
    const current = await currentSession(request, reply)
    const { session, token, result } = await retryCollisions(async (tx) => {
      const now = new Date(clock.now())
      const [known] = await tx
        .update(account)
        .set({ lastSignInAt: now })
        .where(
          and(eq(account.provider, login.provider), eq(account.providerSubject, login.subject)),
        )
        .returning({ playerId: account.playerId })
      let playerId = known?.playerId
      if (playerId === undefined) {
        // Only a guest takes the new login. A registered player here is someone else on a shared browser.
        const [guest] = current
          ? await tx
              .update(player)
              .set({ kind: 'registered' })
              .where(and(eq(player.id, current.playerId), eq(player.kind, 'guest')))
              .returning({ id: player.id })
          : []
        playerId = guest?.id ?? (await insertPlayer(tx, now, 'registered'))
        await tx.insert(account).values({
          provider: login.provider,
          providerSubject: login.subject,
          playerId,
          createdAt: now,
          lastSignInAt: now,
        })
      }
      if (current) {
        await tx
          .update(playerSession)
          .set({ revokedAt: now })
          .where(and(eq(playerSession.id, current.sessionId), isNull(playerSession.revokedAt)))
      }
      return {
        ...(await insertSession(tx, now, playerId)),
        result: known ? ('existing' as const) : ('linked' as const),
      }
    })
    setSessionCookie(reply, token)
    resolved.set(request, Promise.resolve(session))
    return result
  }

  async function registeredPlayer(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<string | null> {
    const session = await currentSession(request, reply)
    if (!session) return null
    const [row] = await db()
      .select({ id: player.id })
      .from(player)
      .where(and(eq(player.id, session.playerId), eq(player.kind, 'registered')))
    return row?.id ?? null
  }

  async function addLogin(
    request: FastifyRequest,
    reply: FastifyReply,
    playerId: string,
    login: Login,
  ): Promise<'added' | 'taken' | 'already'> {
    // The browser may have signed out, or in as someone else, while the player was away at the provider.
    if ((await registeredPlayer(request, reply)) !== playerId)
      throw new Error('the player adding a login is no longer signed in')
    const now = new Date(clock.now())
    // Either unique key may stop this: the login opens a player already, or this player has one of its kind.
    await db()
      .insert(account)
      .values({
        provider: login.provider,
        providerSubject: login.subject,
        playerId,
        createdAt: now,
        lastSignInAt: now,
      })
      .onConflictDoNothing()
    const [owner] = await db()
      .select({ playerId: account.playerId })
      .from(account)
      .where(and(eq(account.provider, login.provider), eq(account.providerSubject, login.subject)))
    // No owner: the insert was stopped by the one-login-per-provider key, so this player has one already.
    if (!owner) return 'already'
    return owner.playerId === playerId ? 'added' : 'taken'
  }

  async function hasLogin(playerId: string, provider: Login['provider']): Promise<boolean> {
    const [row] = await db()
      .select({ provider: account.provider })
      .from(account)
      .where(and(eq(account.playerId, playerId), eq(account.provider, provider)))
      .limit(1)
    return row !== undefined
  }

  async function ensurePlayer(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<SessionContext> {
    const existing = await currentSession(request, reply)
    if (existing) return existing
    await botCheck(request, guestCreateLimit)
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
        privateName: shownPrivately,
        playerCode: playerProfile.playerCode,
        avatarId: playerProfile.avatarId,
      })
      .from(player)
      .innerJoin(playerProfile, eq(playerProfile.playerId, player.id))
      .where(eq(player.id, playerId))
      .limit(1)
    if (!row) return null
    const logins = await db()
      .select({ provider: account.provider })
      .from(account)
      .where(eq(account.playerId, playerId))
      .orderBy(account.createdAt)
    return {
      playerId: row.playerId,
      kind: row.kind === 'registered' ? 'registered' : 'guest',
      profile: {
        username: row.username,
        privateName: row.privateName,
        playerCode: row.playerCode,
        avatarId: row.avatarId,
      },
      streak: null,
      logins: logins.map((l) => l.provider as SignInMethod),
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
    const session = await ensurePlayer(request, reply)
    await profileUpdateLimit(request, `player:${session.playerId}`)
    await saveProfile(db(), session.playerId, { avatarId: update.avatarId })
    return meOrGone(session.playerId)
  }

  async function shuffleName(
    request: FastifyRequest,
    reply: FastifyReply,
    league: NameLeague,
  ): Promise<MeResponse> {
    const session = await currentSession(request, reply)
    if (!session) throw new ProblemError(401, 'no_session', 'No session')
    await profileUpdateLimit(request, `player:${session.playerId}`)
    await retryCollisions((tx) =>
      saveProfile(tx, session.playerId, renamed(league, generateUsername())),
    )
    return meOrGone(session.playerId)
  }

  async function chooseName(
    request: FastifyRequest,
    reply: FastifyReply,
    name: string,
    league: NameLeague,
  ): Promise<MeResponse> {
    const playerId = await registeredPlayer(request, reply)
    if (playerId === null)
      throw new ProblemError(403, 'registration_required', 'Sign in to choose a name')
    await profileUpdateLimit(request, `player:${playerId}`)
    if (isNameDisallowed(name)) throw nameNotAllowed()
    const reported = await db()
      .select({ name: nameReport.name, createdAt: nameReport.createdAt })
      .from(nameReport)
      .where(eq(nameReport.playerId, playerId))
    const since = clock.now() - REPORTED_NAMES_WINDOW_MS
    if (reported.filter((r) => r.createdAt.getTime() > since).length >= REPORTED_NAMES_MAX)
      throw new ProblemError(403, 'made_up_names_only', 'Too many of your names were reported')
    if (reported.some((r) => r.name === name.toLowerCase())) throw nameNotAllowed()
    if (await othersHave(playerId, name)) throw nameTaken()
    try {
      await saveProfile(db(), playerId, renamed(league, name))
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken()
      throw err
    }
    return meOrGone(playerId)
  }

  /** A name belongs to one player, whichever league it is for, so nobody can pass for someone else (ADR-0042). */
  async function othersHave(playerId: string, name: string): Promise<boolean> {
    const lower = name.toLowerCase()
    const [row] = await db()
      .select({ playerId: playerProfile.playerId })
      .from(playerProfile)
      .where(
        and(
          ne(playerProfile.playerId, playerId),
          or(
            eq(sql`lower(${playerProfile.username})`, lower),
            eq(sql`lower(${playerProfile.privateName})`, lower),
          ),
        ),
      )
      .limit(1)
    return row !== undefined
  }

  async function replaceReportedName(playerId: string, name: string): Promise<void> {
    await retryCollisions(async (tx) => {
      const now = new Date(clock.now())
      const replaced = await tx
        .update(playerProfile)
        .set({
          username: sql`case when ${playerProfile.username} = ${name} then ${generateUsername()} else ${playerProfile.username} end`,
          privateName: sql`case when ${playerProfile.privateName} = ${name} then ${generateUsername()} else ${playerProfile.privateName} end`,
          updatedAt: now,
        })
        .where(
          and(
            eq(playerProfile.playerId, playerId),
            or(eq(playerProfile.username, name), eq(playerProfile.privateName, name)),
          ),
        )
        .returning({ playerId: playerProfile.playerId })
      if (replaced.length === 0) return
      await tx
        .insert(nameReport)
        .values({ playerId, name: name.toLowerCase(), createdAt: now })
        .onConflictDoNothing()
    })
  }

  async function meOrGone(playerId: string): Promise<MeResponse> {
    const result = await me(playerId)
    if (!result) throw new ProblemError(404, 'player_not_found', 'Player not found')
    return result
  }

  async function saveProfile(
    on: Pick<Db, 'update'>,
    playerId: string,
    change: PgUpdateSetSource<typeof playerProfile>,
  ) {
    const updated = await on
      .update(playerProfile)
      .set({ ...change, updatedAt: new Date(clock.now()) })
      .where(eq(playerProfile.playerId, playerId))
      .returning({ playerId: playerProfile.playerId })
    if (updated.length === 0) throw new ProblemError(404, 'player_not_found', 'Player not found')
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
      await db().transaction(async (tx) => {
        // Codes waiting for the daily clean-up hold the player's address, so they go now.
        await tx.delete(emailCode).where(
          inArray(
            emailCode.email,
            tx
              .select({ email: account.providerSubject })
              .from(account)
              .where(and(eq(account.playerId, session.playerId), eq(account.provider, 'email'))),
          ),
        )
        // Every owned table cascades from player (fitness-tested).
        await tx.delete(player).where(eq(player.id, session.playerId))
      })
      request.log.info({ playerId: session.playerId }, 'player deleted')
    }
    resolved.set(request, Promise.resolve(null))
    clearSessionCookie(reply)
  }

  return {
    currentSession,
    ensurePlayer,
    me,
    logout,
    updateProfile,
    shuffleName,
    chooseName,
    replaceReportedName,
    signIn,
    addLogin,
    hasLogin,
    registeredPlayer,
    exportData,
    deletePlayer,
  }
}
