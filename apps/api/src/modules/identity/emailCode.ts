import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import type { Clock } from '../../platform/clock'
import type { Database } from '../../platform/db'
import type { SendEmail } from '../../platform/email'
import { uuidv7 } from '../../platform/ids'
import { ProblemError } from '../../platform/problem'
import { emailCode } from './tables'
import { hashSessionToken, isWellFormedToken, newSessionToken } from './tokens'

// Sign-in by a six-digit code sent by email (ADR-0022 §3). The code only works in the browser that asked for it,
// which holds a random token in a cookie, so a code read over someone's shoulder is not enough on its own.

export const EMAIL_CODE_SECONDS = 600
/** Five guesses at a million codes, at most ten codes a day for one address: about 1 in 20,000 a day. */
export const MAX_ATTEMPTS = 5
const PER_HOUR = 5
const PER_DAY = 10
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

export interface EmailCodes {
  /** Sends a code. Returns the token for this browser's cookie. */
  start(email: string): Promise<string>
  /** The proven address. Throws `code_expired` or `code_wrong`; a code works once. */
  verify(token: string | undefined, code: string): Promise<string>
}

export interface EmailCodesDeps {
  database: Database | null
  clock: Clock
  pepper: string
  send: SendEmail
}

const expired = () =>
  new ProblemError(400, 'code_expired', 'Code expired', 'Ask for a new code and try again.')

function message(code: string) {
  const text = `Your Top 10 Trivia sign-in code is ${code}\n\nIt works for 10 minutes, in the browser where you asked for it.\n\nIf you didn't ask for this, you can ignore it. Never share the code with anyone.\n`
  const html = `<div style="font-family:sans-serif;font-size:16px;line-height:1.5"><p>Your Top 10 Trivia sign-in code is</p><p style="font-size:32px;font-weight:bold;letter-spacing:4px">${code}</p><p>It works for 10 minutes, in the browser where you asked for it.</p><p>If you didn't ask for this, you can ignore it. Never share the code with anyone.</p></div>`
  return { subject: `${code} is your Top 10 Trivia code`, text, html }
}

export function createEmailCodes({ database, clock, pepper, send }: EmailCodesDeps): EmailCodes {
  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }
  /** Bound to the row, so equal codes never have equal hashes. */
  const hashCode = (id: string, code: string) =>
    createHmac('sha256', pepper).update(`email-code:${id}:${code}`).digest()

  async function start(email: string): Promise<string> {
    const now = clock.now()
    const id = uuidv7(now)
    const token = newSessionToken()
    const code = String(randomInt(1_000_000)).padStart(6, '0')
    await db().transaction(async (tx) => {
      // One request at a time for an address, so the limits below can't be raced. Kept in the database, so they
      // hold across instances and restarts.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${email}, 0))`)
      const recent = await tx
        .select({ createdAt: emailCode.createdAt })
        .from(emailCode)
        .where(and(eq(emailCode.email, email), gt(emailCode.createdAt, new Date(now - DAY_MS))))
      const times = recent.map((r) => r.createdAt.getTime()).sort((a, b) => b - a)
      const hourly = times[PER_HOUR - 1]
      const daily = times[PER_DAY - 1]
      const wait = Math.max(
        hourly === undefined ? 0 : hourly + HOUR_MS - now,
        daily === undefined ? 0 : daily + DAY_MS - now,
      )
      if (wait > 0) {
        const seconds = Math.ceil(wait / 1000)
        throw new ProblemError(
          429,
          'rate_limited',
          'Too many requests',
          `Retry after ${seconds} seconds.`,
          { 'retry-after': String(seconds) },
        )
      }
      await tx.insert(emailCode).values({
        id,
        tokenHash: hashSessionToken(pepper, token),
        codeHash: hashCode(id, code),
        email,
        createdAt: new Date(now),
        expiresAt: new Date(now + EMAIL_CODE_SECONDS * 1000),
      })
    })
    // After the commit: no transaction waits on the vendor, and a failed send still counts towards the limits.
    await send({ to: email, ...message(code) })
    return token
  }

  async function verify(token: string | undefined, code: string): Promise<string> {
    if (token === undefined || !isWellFormedToken(token)) throw expired()
    const now = new Date(clock.now())
    // Counted before the code is checked, so parallel guesses can't share an attempt.
    const [row] = await db()
      .update(emailCode)
      .set({ attempts: sql`${emailCode.attempts} + 1` })
      .where(
        and(
          eq(emailCode.tokenHash, hashSessionToken(pepper, token)),
          isNull(emailCode.usedAt),
          gt(emailCode.expiresAt, now),
          lt(emailCode.attempts, MAX_ATTEMPTS),
        ),
      )
      .returning()
    if (!row) throw expired()
    if (!timingSafeEqual(row.codeHash, hashCode(row.id, code))) {
      if (row.attempts >= MAX_ATTEMPTS) throw expired()
      throw new ProblemError(400, 'code_wrong', 'Wrong code', 'Check the code and try again.')
    }
    const used = await db()
      .update(emailCode)
      .set({ usedAt: now })
      .where(and(eq(emailCode.id, row.id), isNull(emailCode.usedAt)))
      .returning({ id: emailCode.id })
    if (used.length === 0) throw expired()
    return row.email
  }

  return { start, verify }
}
