import { randomInt } from 'node:crypto'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Feedback, RoundView, StartRoundRequest } from '@t10/contracts'
import {
  DIFFICULTIES,
  QUESTIONS_PER_ROUND,
  dailyKeyFromInstant,
  durationFor,
  mulberry32,
  selectUnlimited,
  type Difficulty,
} from '@t10/domain'
import type { Clock } from '../../platform/clock'
import { isUniqueViolation, type Database, type Db } from '../../platform/db'
import { uuidv7 } from '../../platform/ids'
import { ProblemError } from '../../platform/problem'
import type { KeyedRateLimitCheck } from '../../platform/rateLimit'
import { category, dailyChallengeQuestion, question, questionAnswer, questionVersion } from '../content'
import type { Identity } from '../identity'
import { dailyAttempt, round, roundAnswer, roundQuestion } from './tables'

/** Unlimited avoids questions served in the player's last N rounds (ADR-0010 §2; **estimate**). */
export const UNLIMITED_NO_REPEAT_ROUNDS = 50

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Reader = Db | Tx

interface Pin {
  questionId: string
  contentVersion: number
}

interface Candidate extends Pin {
  id: string
  categoryId: string
  difficulty: Difficulty
}

type Plan =
  | { mode: 'daily'; dateKey: string; difficulty: Difficulty; pins: Pin[] }
  | {
      mode: 'unlimited'
      difficulty: Difficulty | 'mixed'
      categories: string[]
      relaxed: boolean
      candidates: Candidate[]
    }

export interface StartResult {
  /** False when an existing round was resumed (Daily) or replayed (same Idempotency-Key). */
  created: boolean
  view: RoundView
}

export interface RoundsDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  /** ADR-0009 §4: POST /rounds per player. */
  startLimit: KeyedRateLimitCheck
}

export interface Rounds {
  /** A write (ensurePlayer). Refusals that need no player (not published, pool too small) never create a guest. */
  start(request: FastifyRequest, reply: FastifyReply, body: StartRoundRequest, idempotencyKey: string): Promise<StartResult>
  /** Owner only; anyone else (or no session) gets 404. Never creates a player. */
  get(request: FastifyRequest, reply: FastifyReply, roundId: string): Promise<RoundView>
}

const notFound = () => new ProblemError(404, 'round_not_found', 'Round not found')
const isDifficulty = (d: string): d is Difficulty => (DIFFICULTIES as readonly string[]).includes(d)
const sortedUnique = (values: readonly string[]) => [...new Set(values)].sort()
const iso = (d: Date) => d.toISOString()

function feedbackOf(slot: {
  status: string
  resultKind: string | null
  matchedRank: number | null
  points: number
  matched: string | null
}): Feedback | null {
  if (slot.status !== 'answered') return null
  switch (slot.resultKind) {
    case 'ranked':
      // The player's own matched answer only (ADR-0005, ADR-0010 §8).
      if (slot.matchedRank === null || slot.matched === null) throw new Error('ranked answer without a matched rank')
      return { kind: 'ranked', rank: slot.matchedRank, matched: slot.matched, points: slot.points }
    case 'extra':
      if (slot.matchedRank === null) throw new Error('extra answer without a matched rank')
      return { kind: 'extra', rank: slot.matchedRank, points: 0 }
    case 'none':
    case 'ambiguous':
      return { kind: slot.resultKind, points: 0 }
    default:
      return null
  }
}

/** The pre-finish view: prompts, rank hints, categories and own feedback. Never reads answers beyond the matched one. */
async function readView(tx: Reader, roundId: string, playerId: string, serverNow: number): Promise<RoundView | null> {
  const [r] = await tx
    .select()
    .from(round)
    .where(and(eq(round.id, roundId), eq(round.playerId, playerId)))
    .limit(1)
  if (!r) return null
  const questions = await tx
    .select({
      position: roundQuestion.position,
      questionId: roundQuestion.questionId,
      prompt: questionVersion.prompt,
      rankHint: questionVersion.rankHint,
      categoryId: question.categoryId,
    })
    .from(roundQuestion)
    .innerJoin(
      questionVersion,
      and(
        eq(questionVersion.questionId, roundQuestion.questionId),
        eq(questionVersion.contentVersion, roundQuestion.contentVersion),
      ),
    )
    .innerJoin(question, eq(question.id, roundQuestion.questionId))
    .where(eq(roundQuestion.roundId, roundId))
    .orderBy(asc(roundQuestion.position))
  const slots = await tx
    .select({
      position: roundAnswer.position,
      status: roundAnswer.status,
      skips: roundAnswer.skips,
      resultKind: roundAnswer.resultKind,
      matchedRank: roundAnswer.matchedRank,
      points: roundAnswer.points,
      matched: questionAnswer.canonical,
    })
    .from(roundAnswer)
    .innerJoin(
      roundQuestion,
      and(eq(roundQuestion.roundId, roundAnswer.roundId), eq(roundQuestion.position, roundAnswer.position)),
    )
    .leftJoin(
      questionAnswer,
      and(
        eq(roundAnswer.resultKind, 'ranked'),
        eq(questionAnswer.questionId, roundQuestion.questionId),
        eq(questionAnswer.contentVersion, roundQuestion.contentVersion),
        eq(questionAnswer.rank, roundAnswer.matchedRank),
      ),
    )
    .where(eq(roundAnswer.roundId, roundId))
    .orderBy(asc(roundAnswer.position))

  // Enum casts below are guaranteed by the table CHECK constraints; the response schema re-validates.
  return {
    roundId: r.id,
    mode: r.mode as RoundView['mode'],
    dateKey: r.dailyDate,
    difficulty: r.difficulty as RoundView['difficulty'],
    timing: r.timing as RoundView['timing'],
    durationMs: r.durationMs,
    startedAt: iso(r.startedAt),
    endsAt: r.endsAt ? iso(r.endsAt) : null,
    serverNow: iso(new Date(serverNow)),
    status: r.status as RoundView['status'],
    endReason: r.endReason as RoundView['endReason'],
    current: r.currentPosition,
    questions,
    slots: slots.map((s) => ({
      position: s.position,
      status: s.status as RoundView['slots'][number]['status'],
      skips: s.skips,
      feedback: feedbackOf(s),
    })),
    score: slots.reduce((sum, s) => sum + s.points, 0),
  }
}

export function createRounds({ database, clock, identity, startLimit }: RoundsDeps): Rounds {
  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  /** Read-only checks before any write, so a refused start never creates a guest. */
  async function plan(body: StartRoundRequest, now: number): Promise<Plan> {
    if (body.mode === 'daily') {
      const dateKey = dailyKeyFromInstant(now)
      const pins = await db()
        .select({ questionId: dailyChallengeQuestion.questionId, contentVersion: dailyChallengeQuestion.contentVersion })
        .from(dailyChallengeQuestion)
        .where(and(eq(dailyChallengeQuestion.dailyDate, dateKey), eq(dailyChallengeQuestion.difficulty, body.difficulty)))
        .orderBy(asc(dailyChallengeQuestion.position))
      if (pins.length === 0) {
        throw new ProblemError(409, 'daily_not_published', 'Daily not published', `No ${body.difficulty} Daily for ${dateKey}.`)
      }
      return { mode: 'daily', dateKey, difficulty: body.difficulty, pins }
    }
    const categories = sortedUnique(body.categories)
    const rows = await db()
      .select({
        id: question.id,
        categoryId: question.categoryId,
        difficulty: question.difficulty,
        contentVersion: question.currentVersion,
      })
      .from(question)
      .innerJoin(category, eq(category.id, question.categoryId))
      .where(
        and(
          eq(question.approvalStatus, 'verified'),
          eq(category.active, true),
          inArray(question.categoryId, categories),
          body.difficulty === 'mixed' ? undefined : eq(question.difficulty, body.difficulty),
        ),
      )
    const candidates = rows.flatMap((q) =>
      isDifficulty(q.difficulty) ? [{ ...q, questionId: q.id, difficulty: q.difficulty }] : [],
    )
    if (candidates.length < QUESTIONS_PER_ROUND) {
      throw new ProblemError(422, 'not_enough_questions', 'Not enough questions', 'Choose more categories or another difficulty.')
    }
    return { mode: 'unlimited', difficulty: body.difficulty, categories, relaxed: body.relaxed, candidates }
  }

  /** Same key → the same round; same key with another request → 422 (ADR-0010 §2.6). */
  async function replay(tx: Reader, playerId: string, key: string, body: StartRoundRequest): Promise<StartResult | null> {
    const [r] = await tx
      .select({ id: round.id, mode: round.mode, difficulty: round.difficulty, timing: round.timing, categories: round.categories })
      .from(round)
      .where(and(eq(round.playerId, playerId), eq(round.startIdempotencyKey, key)))
      .limit(1)
    if (!r) return null
    const same =
      r.mode === body.mode &&
      r.difficulty === body.difficulty &&
      (body.mode === 'daily'
        ? r.timing === 'timed'
        : r.timing === (body.relaxed ? 'relaxed' : 'timed') &&
          JSON.stringify(r.categories) === JSON.stringify(sortedUnique(body.categories)))
    if (!same) {
      throw new ProblemError(422, 'idempotency_key_reused', 'Idempotency key reused', 'This key started a different round.')
    }
    const view = await readView(tx, r.id, playerId, clock.now())
    if (!view) throw notFound()
    return { created: false, view }
  }

  /** The player's attempt at this Daily: resume while playing, else 409 (ADR-0010 §2.2). */
  async function existingDaily(tx: Tx, playerId: string, dateKey: string, difficulty: Difficulty): Promise<StartResult | null> {
    const [attempt] = await tx
      .select({ roundId: dailyAttempt.roundId, status: round.status })
      .from(dailyAttempt)
      .innerJoin(round, eq(round.id, dailyAttempt.roundId))
      .where(
        and(eq(dailyAttempt.playerId, playerId), eq(dailyAttempt.dailyDate, dateKey), eq(dailyAttempt.difficulty, difficulty)),
      )
      .limit(1)
    if (!attempt) return null
    if (attempt.status !== 'playing') {
      throw new ProblemError(
        409,
        'daily_already_played',
        'Daily already played',
        `The ${difficulty} Daily for ${dateKey} is finished.`,
        {},
        { roundId: attempt.roundId },
      )
    }
    const view = await readView(tx, attempt.roundId, playerId, clock.now())
    if (!view) throw notFound()
    return { created: false, view }
  }

  async function pickUnlimited(tx: Tx, playerId: string, candidates: readonly Candidate[], difficulty: Difficulty | 'mixed', categories: string[]): Promise<Pin[]> {
    const recent = tx
      .select({ id: round.id })
      .from(round)
      .where(eq(round.playerId, playerId))
      .orderBy(desc(round.startedAt))
      .limit(UNLIMITED_NO_REPEAT_ROUNDS)
    const seen = await tx
      .selectDistinct({ id: roundQuestion.questionId })
      .from(roundQuestion)
      .where(inArray(roundQuestion.roundId, recent))
    const rand = mulberry32(randomInt(2 ** 32))
    return selectUnlimited(candidates, { categories, difficulty }, new Set(seen.map((s) => s.id)), QUESTIONS_PER_ROUND, rand)
  }

  async function insertRound(tx: Tx, playerId: string, key: string, p: Plan, pins: readonly Pin[], now: number): Promise<string> {
    const id = uuidv7(now)
    const startedAt = new Date(now)
    const relaxed = p.mode === 'unlimited' && p.relaxed
    const durationMs = relaxed ? null : durationFor(p.difficulty)
    await tx.insert(round).values({
      id,
      playerId,
      mode: p.mode,
      dailyDate: p.mode === 'daily' ? p.dateKey : null,
      difficulty: p.difficulty,
      timing: relaxed ? 'relaxed' : 'timed',
      categories: p.mode === 'unlimited' ? p.categories : null,
      durationMs,
      startedAt,
      endsAt: durationMs === null ? null : new Date(now + durationMs),
      lastActionAt: startedAt,
      startIdempotencyKey: key,
    })
    if (p.mode === 'daily') {
      await tx.insert(dailyAttempt).values({ playerId, dailyDate: p.dateKey, difficulty: p.difficulty, roundId: id, claimedAt: startedAt })
    }
    await tx.insert(roundQuestion).values(
      pins.map((pin, position) => ({ roundId: id, position, questionId: pin.questionId, contentVersion: pin.contentVersion })),
    )
    await tx.insert(roundAnswer).values(pins.map((_, position) => ({ roundId: id, position })))
    return id
  }

  async function start(
    request: FastifyRequest,
    reply: FastifyReply,
    body: StartRoundRequest,
    key: string,
  ): Promise<StartResult> {
    const now = clock.now()
    const existing = await identity.currentSession(request, reply)
    if (existing) {
      await startLimit(request, `player:${existing.playerId}`)
      // Before planning: a retry after London midnight must still get its original round.
      const replayed = await replay(db(), existing.playerId, key, body)
      if (replayed) return replayed
    }
    const p = await plan(body, now)
    const session = existing ?? (await identity.ensurePlayer(request, reply))
    if (!existing) await startLimit(request, `player:${session.playerId}`)

    for (let attempt = 1; ; attempt++) {
      try {
        return await db().transaction(async (tx) => {
          const replayed = await replay(tx, session.playerId, key, body)
          if (replayed) return replayed
          if (p.mode === 'daily') {
            const prior = await existingDaily(tx, session.playerId, p.dateKey, p.difficulty)
            if (prior) return prior
          }
          const pins =
            p.mode === 'daily' ? p.pins : await pickUnlimited(tx, session.playerId, p.candidates, p.difficulty, p.categories)
          const roundId = await insertRound(tx, session.playerId, key, p, pins, now)
          const view = await readView(tx, roundId, session.playerId, clock.now())
          if (!view) throw new Error('round vanished inside its own transaction')
          return { created: true, view }
        })
      } catch (err) {
        // A concurrent start (same key, or the same Daily) committed first; the next pass returns it.
        if (!isUniqueViolation(err) || attempt >= 2) throw err
      }
    }
  }

  async function get(request: FastifyRequest, reply: FastifyReply, roundId: string): Promise<RoundView> {
    const session = await identity.currentSession(request, reply)
    if (!session) throw notFound()
    const view = await db().transaction((tx) => readView(tx, roundId, session.playerId, clock.now()), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    })
    if (!view) throw notFound()
    return view
  }

  return { start, get }
}
