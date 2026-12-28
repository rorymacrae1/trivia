import { and, eq, isNull, lt, or, sql } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { ReminderRemove, ReminderRequest } from '@t10/contracts'
import { DIFFICULTIES, dailyKeyFromInstant, londonHourOf, nextDailyResetAt } from '@t10/domain'
import type { Clock } from '../../platform/clock'
import type { Database, Db } from '../../platform/db'
import { ProblemError } from '../../platform/problem'
import type { Identity } from '../identity'
import { dailyProgress } from '../progress'
import { pushSubscription } from './tables'

/**
 * The browser push services (ADR-0028 §4). The server POSTs to a subscription's endpoint, so it only accepts these
 * hosts: never an address the browser made up, which would let anyone point our server at any URL.
 */
const PUSH_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge on Android, Samsung Internet
  'updates.push.services.mozilla.com', // Firefox
  'web.push.apple.com', // Safari
]
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com']

export function isPushEndpoint(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false
  const host = url.hostname.toLowerCase()
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s))
}

/**
 * Sends one push, which the push service drops if it can't deliver it in `ttlSeconds`. `gone`: the browser
 * unsubscribed (404/410), so the row is deleted.
 */
export type PushSend = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  ttlSeconds: number,
) => Promise<'sent' | 'gone' | 'failed'>

/** Browsers per player that can be reminded (ADR-0028 §4). */
export const MAX_PER_PLAYER = 5

/** Most per pass, so a slow push service can't hold the job runner. The rest go next hour. */
const SEND_BATCH = 500

export const REMINDER_TEXT = {
  title: 'Your Daily is ready',
  body: "Easy, Medium and Hard are waiting. Today's questions go at midnight.",
  // `from` is counted as how the visit started, then dropped from the address (ADR-0034).
  url: '/daily?from=reminder',
}
/** For someone who has finished a level or two today: not all three are waiting. */
const startedBody = (left: number) =>
  `You have ${left} ${left === 1 ? 'level' : 'levels'} left to play. Today's questions go at midnight.`

/**
 * The hourly job: remind everyone whose chosen London hour it is and who hasn't finished today's Daily yet. At most
 * once per London day per browser, also when the job is retried.
 */
export async function sendDueReminders(
  db: Db,
  now: number,
  send: PushSend,
): Promise<{ sent: number; gone: number; failed: number; skipped: number }> {
  const today = dailyKeyFromInstant(now)
  const notSentToday = or(
    isNull(pushSubscription.lastSentDate),
    lt(pushSubscription.lastSentDate, today),
  )
  const due = await db
    .select({
      endpoint: pushSubscription.endpoint,
      p256dh: pushSubscription.p256dh,
      auth: pushSubscription.auth,
      played: dailyProgress.playedCount,
    })
    .from(pushSubscription)
    .leftJoin(
      dailyProgress,
      and(
        eq(dailyProgress.playerId, pushSubscription.playerId),
        eq(dailyProgress.dailyDate, today),
      ),
    )
    .where(and(eq(pushSubscription.hour, londonHourOf(now)), notSentToday))
    .limit(SEND_BATCH)

  const counts = { sent: 0, gone: 0, failed: 0, skipped: 0 }
  for (const s of due) {
    // Mark first: a crash after sending then sends nothing twice (at most once a day beats at least once).
    // No row: another run got here first, or the player has just turned it off.
    const marked = await db
      .update(pushSubscription)
      .set({ lastSentDate: today })
      .where(and(eq(pushSubscription.endpoint, s.endpoint), notSentToday))
      .returning({ endpoint: pushSubscription.endpoint })
    if (marked.length === 0) continue
    const left = DIFFICULTIES.length - (s.played ?? 0)
    if (left <= 0) {
      counts.skipped++
      continue
    }
    const outcome = await send(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      JSON.stringify(s.played ? { ...REMINDER_TEXT, body: startedBody(left) } : REMINDER_TEXT),
      // Not into tomorrow, when "today's questions" would be the wrong ones.
      Math.ceil((nextDailyResetAt(now) - now) / 1000),
    )
    counts[outcome]++
    if (outcome === 'gone')
      await db.delete(pushSubscription).where(eq(pushSubscription.endpoint, s.endpoint))
  }
  return counts
}

export interface RemindersDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  /** False until all three VAPID settings are set: both routes then answer 404 reminders_off. */
  enabled: boolean
}

export interface Reminders {
  /** PUT /me/reminder: saves (or moves) this browser's reminder for the signed-in or guest player. */
  save(request: FastifyRequest, reply: FastifyReply, body: ReminderRequest): Promise<void>
  /** DELETE /me/reminder: stops this browser's reminder. Idempotent. */
  remove(request: FastifyRequest, reply: FastifyReply, body: ReminderRemove): Promise<void>
}

export function createReminders({ database, clock, identity, enabled }: RemindersDeps): Reminders {
  const db = () => {
    if (!enabled) throw new ProblemError(404, 'reminders_off', 'Reminders are not available')
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  async function playerOf(request: FastifyRequest, reply: FastifyReply): Promise<string> {
    // Never creates a player: a reminder belongs to someone who has played.
    const session = await identity.currentSession(request, reply)
    if (!session) throw new ProblemError(401, 'no_session', 'Play a round first')
    return session.playerId
  }

  async function save(request: FastifyRequest, reply: FastifyReply, body: ReminderRequest) {
    if (!isPushEndpoint(body.endpoint)) {
      throw new ProblemError(
        422,
        'bad_endpoint',
        'Not a push service',
        'That address is not a browser push service.',
      )
    }
    const playerId = await playerOf(request, reply)
    const row = {
      endpoint: body.endpoint,
      playerId,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      hour: body.hour,
      createdAt: new Date(clock.now()),
    }
    // A browser has one subscription. Moving it to another player (a sign-in on this device) is fine: it is theirs.
    // `lastSentDate` stays, so a new hour or saving it again never makes a second reminder in one day.
    await db()
      .insert(pushSubscription)
      .values(row)
      .onConflictDoUpdate({
        target: pushSubscription.endpoint,
        set: {
          playerId,
          p256dh: row.p256dh,
          auth: row.auth,
          hour: row.hour,
        },
      })
    // At most a few browsers per player: the oldest go first.
    await db().execute(sql`
      delete from push_subscription where player_id = ${playerId} and endpoint not in (
        select endpoint from push_subscription where player_id = ${playerId}
        order by created_at desc limit ${MAX_PER_PLAYER}
      )`)
  }

  async function remove(request: FastifyRequest, reply: FastifyReply, body: ReminderRemove) {
    const playerId = await playerOf(request, reply)
    await db()
      .delete(pushSubscription)
      .where(
        and(eq(pushSubscription.endpoint, body.endpoint), eq(pushSubscription.playerId, playerId)),
      )
  }

  return { save, remove }
}
