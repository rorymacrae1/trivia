import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import {
  ANSWER_MAX_LENGTH,
  type HistoryItem,
  type HistoryPage,
  type ImportRequest,
  type ImportResponse,
  type ImportRoundResult,
} from '@t10/contracts'
import {
  QUESTIONS_PER_ROUND,
  REST_MAX_MS,
  durationFor,
  halfLost,
  isDateKey,
  matchAnswer,
  pointsForResult,
  toRoundResult,
  type Question,
  type QuestionSlot,
  type RoundResult,
} from '@t10/domain'
import type { Clock } from '../../platform/clock'
import type { Database, Db } from '../../platform/db'
import { uuidv7 } from '../../platform/ids'
import { ProblemError } from '../../platform/problem'
import type { KeyedRateLimitCheck } from '../../platform/rateLimit'
import { createQuestionLoader, question, type LoadPinnedQuestions } from '../content'
import type { Identity } from '../identity'
import { slotColumns, toState } from './engine'
import { round, roundAnswer, roundQuestion } from './tables'

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** Imported rounds must have started after the prototype existed. */
export const IMPORT_EPOCH_MS = Date.parse('2025-01-01T00:00:00Z')
/** A client clock this far ahead of the server is still believed (finishedAt ≤ now + skew). */
const IMPORT_CLOCK_SKEW_MS = 5 * 60_000
/** Longest timed duration an import may claim; anything else falls back to the difficulty's duration. */
const IMPORT_MAX_DURATION_MS = 3_600_000
const INT4_MAX = 2_147_483_647
/** Rounds per INSERT statement (round_answer has 12 columns: 100 rounds stay far below 65,535 parameters). */
const INSERT_CHUNK = 100
/** Round ids per `IN (...)` when reading a player's whole history. */
const READ_CHUNK = 5_000

const READ_ONLY = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const

/** A player's finished rounds as domain results, oldest first, with the category of every question in them. */
export interface FinishedResults {
  results: RoundResult[]
  categoryOf: (questionId: string) => string | undefined
}

export interface RoundHistoryDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  /** ADR-0009 §4: POST /me/import per player. */
  importLimit: KeyedRateLimitCheck
  loadQuestions?: LoadPinnedQuestions
}

export interface RoundHistory {
  /** GET /me/history. A read: never creates a player; without a session the history is empty. */
  page(
    request: FastifyRequest,
    reply: FastifyReply,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<HistoryPage>
  /** Every finished round (live and imported) of a player, for stats. Abandoned rounds are not history. */
  finishedResults(playerId: string): Promise<FinishedResults>
  /** POST /me/import (ADR-0009 §6). A write (ensurePlayer). Never touches progress, streaks or Daily attempts. */
  importResults(
    request: FastifyRequest,
    reply: FastifyReply,
    body: ImportRequest,
  ): Promise<ImportResponse>
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const group = out.get(k)
    if (group) group.push(item)
    else out.set(k, [item])
  }
  return out
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

const invalidCursor = () =>
  new ProblemError(400, 'invalid_cursor', 'Invalid cursor', 'Request the first page again.')

/** Opaque to clients: base64url of `<startedAt ms>.<round id>`, the last row of the previous page. */
export function encodeCursor(startedAt: Date, id: string): string {
  return Buffer.from(`${startedAt.getTime()}.${id}`).toString('base64url')
}

export function decodeCursor(cursor: string): { startedAt: Date; id: string } {
  const m = /^(\d{1,15})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  )
  if (!m?.[1] || !m[2]) throw invalidCursor()
  return { startedAt: new Date(Number(m[1])), id: m[2] }
}

/** As `roundBreakdown` (packages/domain): play time, capped at the duration; rests are not play time. */
function elapsedMs(r: {
  durationMs: number | null
  startedAt: Date
  finishedAt: Date
  pausedMs: number
}): number {
  const played = r.finishedAt.getTime() - r.startedAt.getTime() - r.pausedMs
  return Math.max(0, r.durationMs === null ? played : Math.min(played, r.durationMs))
}

type Rejection = { reason: 'unknown_question' | 'invalid'; detail: string }

interface PlannedImport {
  ref: string
  round: typeof round.$inferInsert
  questions: (typeof roundQuestion.$inferInsert)[]
  answers: (typeof roundAnswer.$inferInsert)[]
}

const clampInt = (n: number, min: number, max: number) =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min

/**
 * One prototype result → the rows of a finished `source = 'import'` round, re-scored on the server against each
 * question's current version (ADR-0009 §6). The client's points and score are ignored.
 */
export function planImport(
  r: ImportRoundResult,
  questions: ReadonlyMap<string, Question>,
  now: number,
): PlannedImport | Rejection {
  const invalid = (detail: string): Rejection => ({ reason: 'invalid', detail })
  const n = r.questionIds.length
  if (n < 1 || n > QUESTIONS_PER_ROUND)
    return invalid(`expected 1–${QUESTIONS_PER_ROUND} questions`)
  if (new Set(r.questionIds).size !== n) return invalid('a question appears twice')
  if (r.records.length !== n || r.records.some((rec, i) => rec.questionId !== r.questionIds[i])) {
    return invalid('records do not match questionIds')
  }
  // round_question references question_version, so an unknown id cannot be stored (ADR-0009 §6 implementation note).
  const unknown = r.questionIds.filter((id) => !questions.has(id))
  if (unknown.length > 0) {
    return { reason: 'unknown_question', detail: `unknown question ids: ${unknown.join(', ')}` }
  }
  const { startedAt, finishedAt } = r
  if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(finishedAt))
    return invalid('timestamps must be integers')
  if (startedAt < IMPORT_EPOCH_MS) return invalid('started before the prototype existed')
  if (finishedAt < startedAt) return invalid('finished before it started')
  if (finishedAt > now + IMPORT_CLOCK_SKEW_MS) return invalid('finished in the future')
  if (r.mode !== 'unlimited') {
    if (r.dateKey === undefined || !isDateKey(r.dateKey))
      return invalid('a Daily round needs a dateKey')
    if (r.timing !== 'timed' || r.difficulty === 'mixed')
      return invalid('a Daily round is timed, at one difficulty')
  }

  const durationMs =
    r.timing === 'relaxed'
      ? null
      : r.durationMs !== null &&
          Number.isSafeInteger(r.durationMs) &&
          r.durationMs > 0 &&
          r.durationMs <= IMPORT_MAX_DURATION_MS
        ? r.durationMs
        : durationFor(r.difficulty)
  // Prototype rests (ADR-0010 §3a), bounded as the round table bounds them.
  const pausedMs =
    durationMs === null ? 0 : clampInt(r.pausedMs ?? 0, 0, QUESTIONS_PER_ROUND * REST_MAX_MS)
  const maxAtMs = Math.min(INT4_MAX, durationMs ?? finishedAt - startedAt)
  const id = uuidv7(startedAt)
  const pinned = r.questionIds.map((qid) => questions.get(qid) as Question) // every id checked above

  const answers: (typeof roundAnswer.$inferInsert)[] = []
  let score = 0
  for (const [position, rec] of r.records.entries()) {
    const q = pinned[position] as Question
    const atMs = clampInt(rec.atMs, 0, maxAtMs)
    const skips = clampInt(rec.skips, 0, 1000)
    const text = rec.input.trim()
    let slot: QuestionSlot
    if (rec.result.kind === 'skipped') {
      slot = { status: 'skipped', skips: Math.max(1, skips), lastSkipAtMs: atMs, record: null }
    } else if (rec.result.kind === 'unanswered' || text === '') {
      slot = { status: 'unanswered', skips, lastSkipAtMs: null, record: null }
    } else {
      if (text.length > ANSWER_MAX_LENGTH)
        return invalid(`answer ${position + 1} is over ${ANSWER_MAX_LENGTH} characters`)
      const result = matchAnswer(text, q)
      const points = pointsForResult(result)
      score += points
      slot = {
        status: 'answered',
        skips,
        lastSkipAtMs: null,
        record: { questionId: q.id, input: text, result, points, atMs, skips },
      }
    }
    answers.push({ roundId: id, position, ...slotColumns(slot, new Date(startedAt + atMs)) })
  }

  // Points a miss on Hard cost, in the order the answers were given. Rounds from before ADR-0035 lost none.
  let lost = 0
  let running = 0
  if (r.difficulty === 'hard') {
    for (const a of answers.toSorted((x, y) => (x.atMs ?? 0) - (y.atMs ?? 0))) {
      if (r.records[a.position]?.lost && (a.resultKind === 'none' || a.resultKind === 'extra')) {
        a.lost = halfLost(running)
        lost += a.lost
        running -= a.lost
      }
      running += a.points ?? 0
    }
  }

  const busted = r.endReason === 'busted' && r.difficulty === 'hard'
  const ref = `${r.roundId}@${startedAt}`
  return {
    ref,
    round: {
      id,
      playerId: '', // set by the caller
      mode: r.mode,
      dailyDate: r.mode !== 'unlimited' ? (r.dateKey ?? null) : null,
      difficulty: r.difficulty,
      timing: r.timing,
      categories:
        r.mode === 'unlimited' ? [...new Set(pinned.map((q) => q.categoryId))].sort() : null,
      durationMs,
      startedAt: new Date(startedAt),
      endsAt: durationMs === null ? null : new Date(startedAt + durationMs + pausedMs),
      pausedMs,
      finishedAt: new Date(finishedAt),
      lastActionAt: new Date(finishedAt),
      status: 'finished',
      // A wiped round scores 0 (before ADR-0035). Only Hard has them; anything else keeps its points.
      endReason: busted ? 'busted' : r.endReason === 'busted' ? 'completed' : r.endReason,
      currentPosition: 0,
      score: busted ? 0 : score - lost,
      source: 'import',
      sourceRoundRef: ref,
      leaderboardEligible: false,
    },
    questions: pinned.map((q, position) => ({
      roundId: id,
      position,
      questionId: q.id,
      contentVersion: q.contentVersion,
    })),
    answers,
  }
}

export function createRoundHistory({
  database,
  clock,
  identity,
  importLimit,
  loadQuestions = createQuestionLoader(),
}: RoundHistoryDeps): RoundHistory {
  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  async function page(
    request: FastifyRequest,
    reply: FastifyReply,
    query: { cursor?: string | undefined; limit: number },
  ): Promise<HistoryPage> {
    const after = query.cursor === undefined ? null : decodeCursor(query.cursor)
    const session = await identity.currentSession(request, reply)
    if (!session) return { items: [], nextCursor: null }
    return db().transaction(async (tx) => {
      const rows = await tx
        .select({
          id: round.id,
          source: round.source,
          mode: round.mode,
          dailyDate: round.dailyDate,
          difficulty: round.difficulty,
          timing: round.timing,
          durationMs: round.durationMs,
          startedAt: round.startedAt,
          finishedAt: round.finishedAt,
          pausedMs: round.pausedMs,
          endReason: round.endReason,
          score: round.score,
        })
        .from(round)
        .where(
          and(
            eq(round.playerId, session.playerId),
            eq(round.status, 'finished'),
            after
              ? sql`(${round.startedAt}, ${round.id}) < (${after.startedAt}, ${after.id}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(round.startedAt), desc(round.id))
        .limit(query.limit + 1)
      const shown = rows.slice(0, query.limit)
      const counts =
        shown.length === 0
          ? []
          : await tx
              .select({
                roundId: roundAnswer.roundId,
                questions: sql<number>`count(*)::int`,
                answered: sql<number>`(count(*) filter (where ${roundAnswer.status} = 'answered'))::int`,
                correct: sql<number>`(count(*) filter (where ${roundAnswer.points} > 0))::int`,
              })
              .from(roundAnswer)
              .where(
                inArray(
                  roundAnswer.roundId,
                  shown.map((r) => r.id),
                ),
              )
              .groupBy(roundAnswer.roundId)
      const byRound = new Map(counts.map((c) => [c.roundId, c]))
      const items = shown.map((r): HistoryItem => {
        if (r.finishedAt === null || r.endReason === null || r.score === null) {
          throw new Error(`round ${r.id}: finished without a score, end reason or finish time`)
        }
        const c = byRound.get(r.id) ?? { questions: 0, answered: 0, correct: 0 }
        // Enum casts are guaranteed by the table CHECK constraints; the response schema re-validates.
        return {
          roundId: r.id,
          source: r.source as HistoryItem['source'],
          mode: r.mode as HistoryItem['mode'],
          dateKey: r.dailyDate,
          difficulty: r.difficulty as HistoryItem['difficulty'],
          timing: r.timing as HistoryItem['timing'],
          durationMs: r.durationMs,
          startedAt: r.startedAt.toISOString(),
          finishedAt: r.finishedAt.toISOString(),
          endReason: r.endReason as HistoryItem['endReason'],
          score: r.score,
          maxScore: c.questions * 10,
          breakdown: {
            correct: c.correct,
            incorrect: c.answered - c.correct,
            skipped: c.questions - c.answered,
            elapsedMs: elapsedMs({ ...r, finishedAt: r.finishedAt }),
          },
        }
      })
      const last = shown.at(-1)
      return {
        items,
        nextCursor:
          rows.length > query.limit && last ? encodeCursor(last.startedAt, last.id) : null,
      }
    }, READ_ONLY)
  }

  async function finishedResults(playerId: string): Promise<FinishedResults> {
    return db().transaction(async (tx) => {
      const rounds = await tx
        .select()
        .from(round)
        .where(and(eq(round.playerId, playerId), eq(round.status, 'finished')))
        .orderBy(asc(round.startedAt), asc(round.id))
      const pins: (typeof roundQuestion.$inferSelect)[] = []
      const answers: (typeof roundAnswer.$inferSelect)[] = []
      for (const ids of chunks(
        rounds.map((r) => r.id),
        READ_CHUNK,
      )) {
        pins.push(
          ...(await tx.select().from(roundQuestion).where(inArray(roundQuestion.roundId, ids))),
        )
        answers.push(
          ...(await tx.select().from(roundAnswer).where(inArray(roundAnswer.roundId, ids))),
        )
      }
      const distinct = [
        ...new Map(pins.map((p) => [`${p.questionId}@${p.contentVersion}`, p])).values(),
      ]
      const loaded = distinct.length === 0 ? [] : await loadQuestions(tx, distinct)
      const byPin = new Map(loaded.map((q) => [`${q.id}@${q.contentVersion}`, q]))
      const pinsOf = groupBy(pins, (p) => p.roundId)
      const answersOf = groupBy(answers, (a) => a.roundId)
      const results = rounds.flatMap((r) => {
        const qs = (pinsOf.get(r.id) ?? [])
          .sort((a, b) => a.position - b.position)
          .map((p) => {
            const q = byPin.get(`${p.questionId}@${p.contentVersion}`)
            if (!q) throw new Error(`round ${r.id}: question ${p.questionId} not loaded`)
            return q
          })
        const result = toRoundResult(toState(r, qs, answersOf.get(r.id) ?? []))
        return result ? [result] : []
      })
      const category = new Map(loaded.map((q) => [q.id, q.categoryId]))
      return { results, categoryOf: (id: string) => category.get(id) }
    }, READ_ONLY)
  }

  async function insertPlanned(
    tx: Tx,
    playerId: string,
    planned: PlannedImport[],
  ): Promise<number> {
    let imported = 0
    for (const chunk of chunks(planned, INSERT_CHUNK)) {
      // A ref this player already imported conflicts on round_import_ref_key and is skipped.
      const inserted = await tx
        .insert(round)
        .values(chunk.map((p) => ({ ...p.round, playerId })))
        .onConflictDoNothing()
        .returning({ id: round.id })
      const fresh = new Set(inserted.map((i) => i.id))
      const kept = chunk.filter((p) => p.round.id !== undefined && fresh.has(p.round.id))
      if (kept.length === 0) continue
      await tx.insert(roundQuestion).values(kept.flatMap((p) => p.questions))
      await tx.insert(roundAnswer).values(kept.flatMap((p) => p.answers))
      imported += kept.length
    }
    return imported
  }

  async function importResults(
    request: FastifyRequest,
    reply: FastifyReply,
    body: ImportRequest,
  ): Promise<ImportResponse> {
    const existing = await identity.currentSession(request, reply)
    if (existing) await importLimit(request, `player:${existing.playerId}`)
    const session = existing ?? (await identity.ensurePlayer(request, reply))
    if (!existing) await importLimit(request, `player:${session.playerId}`)
    const now = clock.now()

    return db().transaction(async (tx) => {
      const ids = [...new Set(body.results.flatMap((r) => r.questionIds))]
      const current =
        ids.length === 0
          ? []
          : await tx
              .select({ questionId: question.id, contentVersion: question.currentVersion })
              .from(question)
              .where(inArray(question.id, ids))
      const loaded = current.length === 0 ? [] : await loadQuestions(tx, current)
      const byId = new Map(loaded.map((q) => [q.id, q]))

      const rejected: ImportResponse['rejected'] = []
      const planned: PlannedImport[] = []
      const refs = new Set<string>()
      for (const [index, r] of body.results.entries()) {
        const p = planImport(r, byId, now)
        if ('reason' in p) {
          rejected.push({ index, roundId: r.roundId, ...p })
        } else if (!refs.has(p.ref)) {
          // The prototype keeps a Daily round in both history and daily progress: the same round twice.
          refs.add(p.ref)
          planned.push(p)
        }
      }
      const imported = await insertPlanned(tx, session.playerId, planned)
      return {
        received: body.results.length,
        imported,
        alreadyImported: body.results.length - imported - rejected.length,
        rejected,
      }
    })
  }

  return { page, finishedResults, importResults }
}
