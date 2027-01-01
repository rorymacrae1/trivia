import { randomInt } from 'node:crypto'
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
} from 'drizzle-orm'
import type { FastifyReply, FastifyRequest } from 'fastify'
import {
  ANSWER_MAX_LENGTH,
  RoundResults,
  RoundView,
  type Feedback,
  type Problem,
  type RoundActionRequest,
  type RoundResultQuestion,
  type StartRoundRequest,
} from '@t10/contracts'
import {
  CLUE_RANK,
  DIFFICULTIES,
  QUESTIONS_PER_ROUND,
  REST_MAX_MS,
  dailyKeyFromInstant,
  durationFor,
  firstLetterOf,
  catchUpDates,
  missedToRevisit,
  REVISIT_LOOKBACK_ANSWERS,
  mulberry32,
  restMaxMs,
  roundReducer,
  roundScore,
  selectUnlimited,
  unlimitedPool,
  type Difficulty,
  type EndReason,
  type Question,
  type RoundState,
} from '@t10/domain'
import type { Clock } from '../../platform/clock'
import { isUniqueViolation, type Database, type Db } from '../../platform/db'
import { uuidv7 } from '../../platform/ids'
import { ProblemError } from '../../platform/problem'
import type { KeyedRateLimitCheck } from '../../platform/rateLimit'
import {
  category,
  createQuestionLoader,
  dailyChallengeQuestion,
  question,
  questionAnswer,
  questionVersion,
  type LoadPinnedQuestions,
} from '../content'
import type { Identity } from '../identity'
import {
  decide,
  expireAtDeadline,
  helpOf,
  revealedIn,
  type AnswerRow,
  isOverdue,
  replayOf,
  requestHash,
  slotColumns,
  toState,
  type ActionProblem,
  type RoundRow,
  type StoredResponse,
} from './engine'
import { dailyAttempt, round, roundAction, roundAnswer, roundQuestion } from './tables'

/** Unlimited avoids questions served in the player's last N rounds (ADR-0010 §2; **estimate**). */
export const UNLIMITED_NO_REPEAT_ROUNDS = 50
/** ADR-0027: how far back a missed question can come from, and how many answers are read to find it. */
const REVISIT_LOOKBACK_MS = 90 * 86_400_000

/** ADR-0010 §4: a Relaxed round with no action for this long is abandoned (estimate). */
export const RELAXED_IDLE_MS = 24 * 3_600_000
/** How far ahead another instance's clock may have stamped an action (estimate). */
const ACTION_CLOCK_SKEW_MS = 3_600_000
/** ADR-0010 §4: rounds finalised per sweeper pass. */
export const SWEEP_BATCH = 100

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Reader = Db | Tx

/** A round's own rows, as saved. */
interface SavedRound {
  round: RoundRow
  answers: readonly AnswerRow[]
}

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
  | { mode: 'daily' | 'catchup'; dateKey: string; difficulty: Difficulty; pins: Pin[] }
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

/** A round leaving `playing`, passed to finalisers inside the finishing transaction. */
export interface FinishedRound {
  roundId: string
  playerId: string
  mode: 'daily' | 'catchup' | 'unlimited'
  dailyDate: string | null
  difficulty: string
  status: 'finished' | 'abandoned'
  endReason: EndReason
  score: number
  finishedAt: Date
}

/**
 * EXTENSION POINT (M5e, ADR-0010 §5.2–§5.5): daily_progress upsert, streak recompute and the round_finished job
 * plug in here. Runs at most once per round, on the playing → finished/abandoned transition, under the row lock.
 */
export type RoundFinaliser = (tx: Tx, finished: FinishedRound) => Promise<void>

export interface RoundsDeps {
  database: Database | null
  clock: Clock
  identity: Identity
  /** ADR-0009 §4: POST /rounds per player. */
  startLimit: KeyedRateLimitCheck
  /** ADR-0009 §4: POST /rounds/:id/actions per player. */
  actionLimit: KeyedRateLimitCheck
  /** ADR-0010 §3 SUBMIT_GRACE_MS. */
  submitGraceMs: number
  finalisers?: readonly RoundFinaliser[]
  loadQuestions?: LoadPinnedQuestions
}

export interface Rounds {
  /** A write (ensurePlayer). Refusals that need no player (not published, pool too small) never create a guest. */
  start(
    request: FastifyRequest,
    reply: FastifyReply,
    body: StartRoundRequest,
    idempotencyKey: string,
  ): Promise<StartResult>
  /** Owner only; anyone else (or no session) gets 404. Never creates a player. Finalises an overdue round first. */
  get(request: FastifyRequest, reply: FastifyReply, roundId: string): Promise<RoundView>
  /** ADR-0010 §3. Owner only (404 otherwise); never creates a player. 200 → RoundView, 409 → Problem with `round`. */
  act(
    request: FastifyRequest,
    reply: FastifyReply,
    roundId: string,
    body: RoundActionRequest,
    idempotencyKey: string,
  ): Promise<StoredResponse>
  /**
   * ADR-0010 §8 reveal. Owner only (404 otherwise, and for abandoned rounds). 409 round_not_finished while playing.
   * Finalises an overdue round first.
   */
  results(request: FastifyRequest, reply: FastifyReply, roundId: string): Promise<RoundResults>
  /**
   * ADR-0010 §4 sweeper pass: finalises overdue timed rounds and idle Relaxed rounds, at most SWEEP_BATCH.
   * Safe to run from several instances at once. Returns the number of rounds it finalised.
   */
  sweep(): Promise<number>
  /** The player's attempts at a London date's Daily, on the day or as a catch-up, after finalising any that are overdue (ADR-0010 §4). */
  dailyAttempts(playerId: string, dateKey: string): Promise<DailyAttempt[]>
}

/** One claimed Daily difficulty (ADR-0010 §2.2). `score` is null while playing. */
export interface DailyAttempt {
  difficulty: Difficulty
  roundId: string
  status: 'playing' | 'finished'
  score: number | null
}

const ACTION_PROBLEMS: Record<ActionProblem, { title: string; detail: string }> = {
  stale_position: {
    title: 'Stale position',
    detail: 'The round has moved on; adopt the returned round.',
  },
  round_expired: { title: 'Round expired', detail: 'The deadline has passed; the round is over.' },
  round_finished: { title: 'Round finished', detail: 'The round is over.' },
}

/** Rebuilds the ProblemError a stored or fresh 409 stands for; parsing restores the key order jsonb dropped. */
export function problemOf(response: StoredResponse): ProblemError {
  const p = response.body as Problem
  return new ProblemError(
    response.status,
    p.type,
    p.title,
    p.detail,
    {},
    p.round ? { round: RoundView.parse(p.round) } : {},
  )
}

const notFound = () => new ProblemError(404, 'round_not_found', 'Round not found')
const isDifficulty = (d: string): d is Difficulty => (DIFFICULTIES as readonly string[]).includes(d)
const sortedUnique = (values: readonly string[]) => [...new Set(values)].sort()
const iso = (d: Date) => d.toISOString()

function feedbackOf(slot: {
  status: string
  resultKind: string | null
  matchedRank: number | null
  via: string | null
  points: number
  lost: number
  matched: string | null
}): Feedback | null {
  if (slot.status !== 'answered') return null
  const lost = slot.lost > 0 && { lost: slot.lost }
  switch (slot.resultKind) {
    case 'ranked':
      // The player's own matched answer only (ADR-0005, ADR-0010 §8).
      if (slot.matchedRank === null || slot.matched === null)
        throw new Error('ranked answer without a matched rank')
      return {
        kind: 'ranked',
        rank: slot.matchedRank,
        matched: slot.matched,
        points: slot.points,
        ...(slot.via === 'shared' && { shared: true }),
      }
    case 'extra':
      if (slot.matchedRank === null) throw new Error('extra answer without a matched rank')
      return { kind: 'extra', rank: slot.matchedRank, points: 0, ...lost }
    case 'none':
    case 'ambiguous':
      return { kind: slot.resultKind, points: 0, ...lost }
    default:
      return null
  }
}

/** One answer of the reveal. Aliases stay server-side: matching is not part of the reveal. */
function revealAnswer(a: { rank: number; canonical: string; value?: string }) {
  return { rank: a.rank, canonical: a.canonical, ...(a.value !== undefined && { value: a.value }) }
}

/** The reveal of one question for a finished round (ADR-0010 §8). `slot` is the player's row for that position. */
function revealOf(q: Question, position: number, slot: AnswerRow | undefined): RoundResultQuestion {
  if (!slot) throw new Error(`${q.id}: no answer row ${position}`)
  const matched =
    slot.resultKind === 'ranked' && slot.matchedRank !== null
      ? (q.answers.find((a) => a.rank === slot.matchedRank)?.canonical ?? null)
      : null
  const { ranking } = q
  return {
    position,
    questionId: q.id,
    prompt: q.prompt,
    rankHint: q.rankHint,
    categoryId: q.categoryId,
    ranking: {
      metric: ranking.metric,
      ...(ranking.unit !== undefined && { unit: ranking.unit }),
      order: ranking.order,
      rankingEffectiveDate: ranking.rankingEffectiveDate,
      methodology: ranking.methodology,
    },
    answers: [...q.answers].sort((a, b) => a.rank - b.rank).map(revealAnswer),
    extraAnswers: [...q.extraAnswers].sort((a, b) => a.rank - b.rank).map(revealAnswer),
    sources: q.sources.map((s) => ({
      title: s.title,
      url: s.url,
      sourceRetrievedOn: s.sourceRetrievedOn,
    })),
    ...(q.explanation !== undefined && { explanation: q.explanation }),
    player: {
      status: slot.status as RoundResultQuestion['player']['status'],
      input: slot.input,
      points: slot.points,
      feedback: feedbackOf({
        status: slot.status,
        resultKind: slot.resultKind,
        matchedRank: slot.matchedRank,
        via: slot.via,
        points: slot.points,
        lost: slot.lost,
        matched,
      }),
    },
  }
}

/** The round's questions in order: the pin and what a playing round may show. */
function readQuestions(tx: Reader, roundId: string) {
  return tx
    .select({
      position: roundQuestion.position,
      questionId: roundQuestion.questionId,
      contentVersion: roundQuestion.contentVersion,
      prompt: questionVersion.prompt,
      rankHint: questionVersion.rankHint,
      explainer: question.explainer,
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
}

type ShownQuestion = Awaited<ReturnType<typeof readQuestions>>[number]
/** `matched` is the player's own matched answer, null unless it was ranked. */
type ShownSlot = Parameters<typeof feedbackOf>[0] &
  Pick<AnswerRow, 'position' | 'skips' | 'retried'>

/** The pre-finish view: prompts, rank hints, categories and own feedback. Never reads answers beyond the matched one. */
async function readView(
  tx: Reader,
  roundId: string,
  playerId: string,
  serverNow: number,
): Promise<RoundView | null> {
  const [r] = await tx
    .select()
    .from(round)
    .where(and(eq(round.id, roundId), eq(round.playerId, playerId)))
    .limit(1)
  if (!r) return null
  const questions = await readQuestions(tx, roundId)
  const slots = await tx
    .select({
      position: roundAnswer.position,
      status: roundAnswer.status,
      skips: roundAnswer.skips,
      retried: roundAnswer.retried,
      resultKind: roundAnswer.resultKind,
      matchedRank: roundAnswer.matchedRank,
      via: roundAnswer.via,
      points: roundAnswer.points,
      lost: roundAnswer.lost,
      matched: questionAnswer.canonical,
    })
    .from(roundAnswer)
    .innerJoin(
      roundQuestion,
      and(
        eq(roundQuestion.roundId, roundAnswer.roundId),
        eq(roundQuestion.position, roundAnswer.position),
      ),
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

  const answerAt = async (position: number, rank: number) => {
    const [row] = await tx
      .select({ canonical: questionAnswer.canonical })
      .from(roundQuestion)
      .innerJoin(
        questionAnswer,
        and(
          eq(questionAnswer.questionId, roundQuestion.questionId),
          eq(questionAnswer.contentVersion, roundQuestion.contentVersion),
          eq(questionAnswer.rank, rank),
        ),
      )
      .where(and(eq(roundQuestion.roundId, roundId), eq(roundQuestion.position, position)))
      .limit(1)
    return row?.canonical
  }
  const help = helpOf(r)
  const hints = {
    clue: help?.kind === 'clue' ? await answerAt(help.position, CLUE_RANK) : undefined,
    revealed:
      r.revealPosition !== null && r.revealRank !== null
        ? await answerAt(r.revealPosition, r.revealRank)
        : undefined,
  }
  return viewOf(r, questions, slots, hints, serverNow)
}

function viewOf(
  r: RoundRow,
  questions: readonly ShownQuestion[],
  slots: readonly ShownSlot[],
  /** The answers the round's helps were about: the clue's (CLUE_RANK) and the one revealed (ADR-0055). */
  hints: { clue: string | undefined; revealed: string | undefined },
  serverNow: number,
): RoundView {
  const help = helpOf(r)
  // Only the first letter of the clue's answer leaves the server (ADR-0020).
  const clue = help?.kind === 'clue' ? firstLetterOf(hints.clue ?? '') : undefined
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
    pausedAt: r.pausedAt ? iso(r.pausedAt) : null,
    restMaxMs: restMaxMs({
      startedAt: r.startedAt.getTime(),
      pausedAt: r.pausedAt?.getTime() ?? null,
    }),
    creditsWaits: true,
    serverNow: iso(new Date(serverNow)),
    status: r.status as RoundView['status'],
    endReason: r.endReason as RoundView['endReason'],
    current: r.currentPosition,
    questions: questions.map((q) => ({
      position: q.position,
      questionId: q.questionId,
      prompt: q.prompt,
      rankHint: q.rankHint,
      categoryId: q.categoryId,
      ...(q.explainer !== null && { explainer: q.explainer }),
    })),
    slots: slots.map((s) => ({
      position: s.position,
      status: s.status as RoundView['slots'][number]['status'],
      skips: s.skips,
      ...(s.retried && { retried: true }),
      feedback: feedbackOf(s),
    })),
    score: r.endReason === 'busted' ? 0 : slots.reduce((sum, s) => sum + s.points - s.lost, 0),
    help: help && { ...help, ...(clue !== undefined && { clue }) },
    reveal:
      r.revealPosition !== null && r.revealRank !== null && hints.revealed !== undefined
        ? {
            position: r.revealPosition,
            answer: { rank: r.revealRank, canonical: hints.revealed },
          }
        : null,
    suggestion: null,
  }
}

export function createRounds({
  database,
  clock,
  identity,
  startLimit,
  actionLimit,
  submitGraceMs,
  finalisers = [],
  loadQuestions = createQuestionLoader(),
}: RoundsDeps): Rounds {
  const db = () => {
    if (!database) throw new ProblemError(503, 'service_unavailable', 'Service unavailable')
    return database.db
  }

  /** Read-only checks before any write, so a refused start never creates a guest. */
  async function plan(body: StartRoundRequest, now: number): Promise<Plan> {
    if (body.mode !== 'unlimited') {
      const today = dailyKeyFromInstant(now)
      const dateKey = body.mode === 'catchup' ? body.date : today
      if (body.mode === 'catchup' && !catchUpDates(today).includes(dateKey)) {
        throw new ProblemError(
          409,
          'catch_up_closed',
          'Catch-up closed',
          `The ${dateKey} Daily is not open for catch-up.`,
        )
      }
      const pins = await db()
        .select({
          questionId: dailyChallengeQuestion.questionId,
          contentVersion: dailyChallengeQuestion.contentVersion,
        })
        .from(dailyChallengeQuestion)
        .where(
          and(
            eq(dailyChallengeQuestion.dailyDate, dateKey),
            eq(dailyChallengeQuestion.difficulty, body.difficulty),
          ),
        )
        .orderBy(asc(dailyChallengeQuestion.position))
      if (pins.length === 0) {
        throw new ProblemError(
          409,
          'daily_not_published',
          'Daily not published',
          `No ${body.difficulty} Daily for ${dateKey}.`,
        )
      }
      return { mode: body.mode, dateKey, difficulty: body.difficulty, pins }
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
        ),
      )
    // Easy takes only easy questions (ADR-0032).
    const candidates = unlimitedPool(
      rows.flatMap((q) =>
        isDifficulty(q.difficulty) ? [{ ...q, questionId: q.id, difficulty: q.difficulty }] : [],
      ),
      { categories, difficulty: body.difficulty },
    )
    if (candidates.length < QUESTIONS_PER_ROUND) {
      throw new ProblemError(
        422,
        'not_enough_questions',
        'Not enough questions',
        'Choose more categories or another difficulty.',
      )
    }
    return {
      mode: 'unlimited',
      difficulty: body.difficulty,
      categories,
      relaxed: body.relaxed,
      candidates,
    }
  }

  /** Same key → the same round; same key with another request → 422 (ADR-0010 §2.6). */
  async function replay(
    tx: Reader,
    playerId: string,
    key: string,
    body: StartRoundRequest,
  ): Promise<StartResult | null> {
    const [r] = await tx
      .select({
        id: round.id,
        mode: round.mode,
        dailyDate: round.dailyDate,
        difficulty: round.difficulty,
        timing: round.timing,
        categories: round.categories,
      })
      .from(round)
      .where(and(eq(round.playerId, playerId), eq(round.startIdempotencyKey, key)))
      .limit(1)
    if (!r) return null
    const same =
      r.mode === body.mode &&
      r.difficulty === body.difficulty &&
      (body.mode !== 'unlimited'
        ? r.timing === 'timed' && (body.mode === 'daily' || r.dailyDate === body.date)
        : r.timing === (body.relaxed ? 'relaxed' : 'timed') &&
          JSON.stringify(r.categories) === JSON.stringify(sortedUnique(body.categories)))
    if (!same) {
      throw new ProblemError(
        422,
        'idempotency_key_reused',
        'Idempotency key reused',
        'This key started a different round.',
      )
    }
    const view = await readView(tx, r.id, playerId, clock.now())
    if (!view) throw notFound()
    return { created: false, view }
  }

  /** The player's attempt at this Daily: resume while playing, else 409 (ADR-0010 §2.2). */
  async function existingDaily(
    tx: Tx,
    playerId: string,
    dateKey: string,
    difficulty: Difficulty,
  ): Promise<StartResult | null> {
    const [attempt] = await tx
      .select({ roundId: dailyAttempt.roundId, status: round.status })
      .from(dailyAttempt)
      .innerJoin(round, eq(round.id, dailyAttempt.roundId))
      .where(
        and(
          eq(dailyAttempt.playerId, playerId),
          eq(dailyAttempt.dailyDate, dateKey),
          eq(dailyAttempt.difficulty, difficulty),
        ),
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

  async function pickUnlimited(
    tx: Tx,
    playerId: string,
    candidates: readonly Candidate[],
    difficulty: Difficulty | 'mixed',
    categories: string[],
  ): Promise<Pin[]> {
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
    // ADR-0027: questions this player missed, newest first, from their last finished rounds.
    const now = clock.now()
    const answers = await tx
      .select({
        questionId: roundQuestion.questionId,
        points: roundAnswer.points,
        kind: roundAnswer.resultKind,
        finishedAt: round.finishedAt,
      })
      .from(round)
      .innerJoin(roundQuestion, eq(roundQuestion.roundId, round.id))
      .innerJoin(
        roundAnswer,
        and(
          eq(roundAnswer.roundId, roundQuestion.roundId),
          eq(roundAnswer.position, roundQuestion.position),
        ),
      )
      .where(
        and(
          eq(round.playerId, playerId),
          eq(round.status, 'finished'),
          gte(round.finishedAt, new Date(now - REVISIT_LOOKBACK_MS)),
        ),
      )
      .orderBy(desc(round.finishedAt))
      .limit(REVISIT_LOOKBACK_ANSWERS)
    const revisit = missedToRevisit(
      answers.map((a) => ({
        finishedAt: a.finishedAt?.getTime() ?? 0,
        records: [{ questionId: a.questionId, points: a.points, result: { kind: a.kind ?? '' } }],
      })),
      now,
    )
    const rand = mulberry32(randomInt(2 ** 32))
    return selectUnlimited(
      candidates,
      { categories, difficulty },
      new Set(seen.map((s) => s.id)),
      QUESTIONS_PER_ROUND,
      rand,
      revisit,
    )
  }

  async function insertRound(
    tx: Tx,
    playerId: string,
    key: string,
    p: Plan,
    pins: readonly Pin[],
    now: number,
  ): Promise<string> {
    const id = uuidv7(now)
    const startedAt = new Date(now)
    const relaxed = p.mode === 'unlimited' && p.relaxed
    const durationMs = relaxed ? null : durationFor(p.difficulty)
    await tx.insert(round).values({
      id,
      playerId,
      mode: p.mode,
      dailyDate: p.mode !== 'unlimited' ? p.dateKey : null,
      difficulty: p.difficulty,
      timing: relaxed ? 'relaxed' : 'timed',
      categories: p.mode === 'unlimited' ? p.categories : null,
      durationMs,
      startedAt,
      endsAt: durationMs === null ? null : new Date(now + durationMs),
      // The clock waits for the questions to reach the player's screen (ADR-0052).
      pausedAt: durationMs === null ? null : startedAt,
      lastActionAt: startedAt,
      startIdempotencyKey: key,
    })
    if (p.mode !== 'unlimited') {
      await tx.insert(dailyAttempt).values({
        playerId,
        dailyDate: p.dateKey,
        difficulty: p.difficulty,
        roundId: id,
        claimedAt: startedAt,
      })
    }
    await tx.insert(roundQuestion).values(
      pins.map((pin, position) => ({
        roundId: id,
        position,
        questionId: pin.questionId,
        contentVersion: pin.contentVersion,
      })),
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
      // Before planning: a retry after London midnight must still get its original round. Before the limit:
      // a replay answers from the stored round and must not use up the player's start quota.
      const replayed = await replay(db(), existing.playerId, key, body)
      if (replayed) return replayed
      await startLimit(request, `player:${existing.playerId}`)
    }
    const p = await plan(body, now)
    const session = existing ?? (await identity.ensurePlayer(request, reply))
    if (!existing) await startLimit(request, `player:${session.playerId}`)

    for (let attempt = 1; ; attempt++) {
      try {
        return await db().transaction(async (tx) => {
          const replayed = await replay(tx, session.playerId, key, body)
          if (replayed) return replayed
          if (p.mode !== 'unlimited') {
            const prior = await existingDaily(tx, session.playerId, p.dateKey, p.difficulty)
            if (prior) return prior
          }
          const pins =
            p.mode !== 'unlimited'
              ? p.pins
              : await pickUnlimited(tx, session.playerId, p.candidates, p.difficulty, p.categories)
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

  async function get(
    request: FastifyRequest,
    reply: FastifyReply,
    roundId: string,
  ): Promise<RoundView> {
    const session = await identity.currentSession(request, reply)
    if (!session) throw notFound()
    const read = () =>
      db().transaction((tx) => readView(tx, roundId, session.playerId, clock.now()), {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      })
    const view = await read()
    if (!view) throw notFound()
    const endsAt = view.endsAt === null ? null : Date.parse(view.endsAt)
    const pausedAt = view.pausedAt === null ? null : Date.parse(view.pausedAt)
    const startedAt = Date.parse(view.startedAt)
    if (
      !isOverdue(
        { phase: view.status === 'playing' ? 'playing' : 'finished', startedAt, endsAt, pausedAt },
        clock.now(),
        submitGraceMs,
      )
    ) {
      return view
    }
    await settleIfOverdue(roundId, session.playerId)
    const after = await read()
    if (!after) throw notFound()
    return after
  }

  /** ADR-0010 §4 lazy expiry for one player's round, with the sweeper's outcome. */
  async function settleIfOverdue(roundId: string, playerId: string): Promise<void> {
    await db().transaction(async (tx) => {
      const r = await lockRound(tx, roundId, playerId)
      if (!r || r.status !== 'playing') return
      const loaded = await loadRound(tx, r)
      const t = clock.now()
      if (!isOverdue(loaded.state, t, submitGraceMs)) return
      // Daily and catch-up finish as expired (the attempt counts); Unlimited is abandoned (nobody was there).
      await persist(tx, r, loaded, expireAtDeadline(loaded.state), t, {
        finishedAs: r.mode === 'unlimited' ? 'abandoned' : 'finished',
        touch: false,
      })
    })
  }

  async function results(
    request: FastifyRequest,
    reply: FastifyReply,
    roundId: string,
  ): Promise<RoundResults> {
    const session = await identity.currentSession(request, reply)
    if (!session) throw notFound()
    await settleIfOverdue(roundId, session.playerId)
    return db().transaction(
      async (tx) => {
        const [r] = await tx
          .select()
          .from(round)
          .where(and(eq(round.id, roundId), eq(round.playerId, session.playerId)))
          .limit(1)
        // Abandoned rounds were discarded from the player's history, so they have no reveal either.
        if (!r || r.status === 'abandoned') throw notFound()
        if (r.status === 'playing') {
          throw new ProblemError(
            409,
            'round_not_finished',
            'Round not finished',
            'Results are available once the round has ended.',
          )
        }
        if (r.finishedAt === null || r.score === null || r.endReason === null) {
          throw new Error(`round ${r.id}: finished without a score, end reason or finish time`)
        }
        const pins = await tx
          .select({
            questionId: roundQuestion.questionId,
            contentVersion: roundQuestion.contentVersion,
          })
          .from(roundQuestion)
          .where(eq(roundQuestion.roundId, r.id))
          .orderBy(asc(roundQuestion.position))
        const questions = await loadQuestions(tx, pins)
        const slots = await tx
          .select()
          .from(roundAnswer)
          .where(eq(roundAnswer.roundId, r.id))
          .orderBy(asc(roundAnswer.position))
        return {
          roundId: r.id,
          mode: r.mode as RoundResults['mode'],
          dateKey: r.dailyDate,
          difficulty: r.difficulty as RoundResults['difficulty'],
          timing: r.timing as RoundResults['timing'],
          durationMs: r.durationMs,
          startedAt: iso(r.startedAt),
          endReason: r.endReason as RoundResults['endReason'],
          score: r.score,
          finishedAt: iso(r.finishedAt),
          pausedMs: r.pausedMs,
          questions: questions.map((q, position) => revealOf(q, position, slots[position])),
        }
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
  }

  /**
   * One due round, finalised under its own row lock (`SKIP LOCKED`, so two instances never finalise the same
   * round). Returns false when the round is not due or another instance holds it.
   */
  async function finaliseDue(roundId: string): Promise<boolean> {
    return db().transaction(async (tx) => {
      const [r] = await tx
        .select()
        .from(round)
        .where(eq(round.id, roundId))
        .for('update', { skipLocked: true })
      if (!r || r.status !== 'playing') return false
      const t = clock.now()
      const loaded = await loadRound(tx, r)
      if (r.timing === 'relaxed') {
        if (t - r.lastActionAt.getTime() < RELAXED_IDLE_MS) return false
        // Relaxed rounds have no deadline; an idle one ends as "ended" and is abandoned (ADR-0010 §4).
        await persist(tx, r, loaded, roundReducer(loaded.state, { type: 'FINISH', now: t }), t, {
          finishedAs: 'abandoned',
          touch: false,
        })
        return true
      }
      if (!isOverdue(loaded.state, t, submitGraceMs)) return false
      await persist(tx, r, loaded, expireAtDeadline(loaded.state), t, {
        finishedAs: r.mode === 'unlimited' ? 'abandoned' : 'finished',
        touch: false,
      })
      return true
    })
  }

  async function sweep(): Promise<number> {
    const t = clock.now()
    const due = await db()
      .select({ id: round.id })
      .from(round)
      .where(
        and(
          eq(round.status, 'playing'),
          or(
            // Same rule as isOverdue: t > deadline + grace, where a resting round's deadline can move by up to
            // REST_MAX_MS (ADR-0010 §3a), or START_WAIT_MAX_MS before the first question (ADR-0052; finaliseDue
            // checks which). Both branches use the ends_at index.
            and(isNull(round.pausedAt), lt(round.endsAt, new Date(t - submitGraceMs))),
            and(
              isNotNull(round.pausedAt),
              lt(round.endsAt, new Date(t - submitGraceMs - REST_MAX_MS)),
            ),
            and(
              eq(round.timing, 'relaxed'),
              lte(round.lastActionAt, new Date(t - RELAXED_IDLE_MS)),
            ),
          ),
        ),
      )
      .orderBy(asc(round.lastActionAt))
      .limit(SWEEP_BATCH)
    let finalised = 0
    for (const { id } of due) if (await finaliseDue(id)) finalised++
    return finalised
  }

  async function lockRound(
    tx: Tx,
    roundId: string,
    playerId: string,
  ): Promise<RoundRow | undefined> {
    const [r] = await tx
      .select()
      .from(round)
      .where(and(eq(round.id, roundId), eq(round.playerId, playerId)))
      .for('update')
    return r
  }

  async function loadRound(tx: Tx, r: RoundRow) {
    const shown = await readQuestions(tx, r.id)
    const answers = await tx
      .select()
      .from(roundAnswer)
      .where(eq(roundAnswer.roundId, r.id))
      .orderBy(asc(roundAnswer.position))
    const state = toState(r, await loadQuestions(tx, shown), answers)
    return { state, shown, answers }
  }

  /** The view after an action, from the rows already read and written under the lock. */
  function viewAfter(
    saved: SavedRound,
    shown: readonly ShownQuestion[],
    questions: readonly Question[],
    t: number,
  ): RoundView {
    const canonicalOf = (position: number, rank: number | null) =>
      questions[position]?.answers.find((a) => a.rank === rank)?.canonical
    const help = helpOf(saved.round)
    const slots = saved.answers.map((a) => ({
      ...a,
      matched: a.resultKind === 'ranked' ? (canonicalOf(a.position, a.matchedRank) ?? null) : null,
    }))
    const hints = {
      clue: help?.kind === 'clue' ? canonicalOf(help.position, CLUE_RANK) : undefined,
      revealed: revealedIn(saved.round, questions)?.answer?.canonical,
    }
    return viewOf(saved.round, shown, slots, hints, t)
  }

  /**
   * Writes only what the reducer changed (reference-equal state → no writes), then finalises on the transition.
   * Returns the rows as they now are.
   */
  async function persist(
    tx: Tx,
    r: RoundRow,
    { state: before, answers }: { state: RoundState; answers: readonly AnswerRow[] },
    after: RoundState,
    t: number,
    { finishedAs, touch }: { finishedAs: FinishedRound['status']; touch: boolean },
  ): Promise<SavedRound> {
    if (after === before) return { round: r, answers }
    const at = new Date(t)
    const changed = new Map<number, ReturnType<typeof slotColumns>>()
    for (const [position, slot] of after.slots.entries()) {
      if (slot === before.slots[position]) continue
      const columns = slotColumns(slot, at)
      changed.set(position, columns)
      await tx
        .update(roundAnswer)
        .set(columns)
        .where(and(eq(roundAnswer.roundId, r.id), eq(roundAnswer.position, position)))
    }
    const score = roundScore(after)
    const finished =
      before.phase === 'playing' && after.phase === 'finished' && after.endReason !== null
    const finishedAt = new Date(after.finishedAt ?? t)
    const [row] = await tx
      .update(round)
      .set({
        currentPosition: after.current,
        score,
        // The rest after an answer moves the deadline (ADR-0010 §3a).
        ...((after.endsAt !== before.endsAt ||
          after.pausedAt !== before.pausedAt ||
          after.pausedMs !== before.pausedMs) && {
          endsAt: after.endsAt === null ? null : new Date(after.endsAt),
          pausedAt: after.pausedAt === null ? null : new Date(after.pausedAt),
          pausedMs: after.pausedMs,
        }),
        // ADR-0020: the help used. Extra time raises the duration, so ends_at = started_at + duration + rests holds.
        ...(after.help !== before.help &&
          after.help !== null && {
            helpKind: after.help.kind,
            helpPosition: after.help.position,
            durationMs: after.config.durationMs ?? null,
          }),
        ...(after.reveal?.answer &&
          after.reveal !== before.reveal && {
            revealPosition: after.reveal.position,
            revealRank: after.reveal.answer.rank,
          }),
        ...(touch && { lastActionAt: at }),
        ...(finished && {
          status: finishedAs,
          endReason: after.endReason,
          finishedAt,
          // ADR-0010 §5.1.
          leaderboardEligible: r.timing === 'timed' && r.source === 'live',
        }),
      })
      .where(eq(round.id, r.id))
      .returning()
    if (!row) throw new Error('round vanished under its own lock')
    const saved = {
      round: row,
      answers: answers.map((a) => ({ ...a, ...changed.get(a.position) })),
    }
    if (!finished || after.endReason === null) return saved
    const done: FinishedRound = {
      roundId: r.id,
      playerId: r.playerId,
      mode: after.config.mode,
      dailyDate: r.dailyDate,
      difficulty: r.difficulty,
      status: finishedAs,
      endReason: after.endReason,
      score,
      finishedAt,
    }
    for (const finalise of finalisers) await finalise(tx, done)
    return saved
  }

  /** Bounded at both ends, so Postgres opens only the weekly partitions the round was played in, not every future one. */
  const duringRound = (r: RoundRow) =>
    and(
      gte(roundAction.receivedAt, r.startedAt),
      lte(roundAction.receivedAt, new Date(clock.now() + ACTION_CLOCK_SKEW_MS)),
    )

  /** Suggestions this question has had (ADR-0033), counted from the action log under the round's lock. */
  async function suggestionsMade(tx: Tx, r: RoundRow, position: number): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(roundAction)
      .where(
        and(
          eq(roundAction.roundId, r.id),
          eq(roundAction.position, position),
          eq(roundAction.outcome, 'suggested'),
          duringRound(r),
        ),
      )
    return row?.n ?? 0
  }

  async function act(
    request: FastifyRequest,
    reply: FastifyReply,
    roundId: string,
    body: RoundActionRequest,
    key: string,
  ): Promise<StoredResponse> {
    const session = await identity.currentSession(request, reply)
    if (!session) throw notFound()
    await actionLimit(request, `player:${session.playerId}`)
    const text =
      body.type === 'SUBMIT' ? body.text : body.type === 'EXPIRE' ? (body.draft ?? '') : ''
    if (text.trim().length > ANSWER_MAX_LENGTH) {
      throw new ProblemError(
        422,
        'answer_too_long',
        'Answer too long',
        `Answers are at most ${ANSWER_MAX_LENGTH} characters.`,
      )
    }
    const hash = requestHash(body)
    return db().transaction(async (tx) => {
      // Lock first: serialises actions on this round and makes the key lookup below safe (ADR-0010 §3 amended).
      const r = await lockRound(tx, roundId, session.playerId)
      if (!r) throw notFound()
      const [prior] = await tx
        .select({ requestHash: roundAction.requestHash, response: roundAction.response })
        .from(roundAction)
        .where(
          and(eq(roundAction.roundId, r.id), eq(roundAction.idempotencyKey, key), duringRound(r)),
        )
        .limit(1)
      if (prior) {
        const replayed = replayOf(prior, hash)
        if (!replayed) {
          throw new ProblemError(
            422,
            'idempotency_key_reused',
            'Idempotency key reused',
            'This key was used for another action.',
          )
        }
        return replayed
      }

      const t = clock.now()
      const loaded = await loadRound(tx, r)
      const before = loaded.state
      const suggested =
        body.type === 'SUBMIT' && body.suggest ? await suggestionsMade(tx, r, before.current) : 0
      const since = r.lastActionAt.getTime()
      const decision = decide(before, body, t, submitGraceMs, suggested, since)
      // ADR-0010 §4: past grace the outcome matches lazy expiry (Unlimited abandoned, Daily finished).
      const finishedAs =
        isOverdue(before, t, submitGraceMs) && r.mode !== 'daily' ? 'abandoned' : 'finished'
      const saved = await persist(tx, r, loaded, decision.state, t, { finishedAs, touch: true })
      const view = viewAfter(saved, loaded.shown, before.config.questions, t)
      if (decision.suggestion) view.suggestion = decision.suggestion
      const response: StoredResponse = decision.problem
        ? {
            status: 409,
            body: {
              type: decision.problem,
              status: 409,
              ...ACTION_PROBLEMS[decision.problem],
              round: view,
            },
          }
        : { status: 200, body: view }
      await tx.insert(roundAction).values({
        roundId: r.id,
        idempotencyKey: key,
        type: body.type,
        position: body.type === 'FINISH' ? null : body.position,
        requestHash: hash,
        receivedAt: new Date(t),
        outcome: decision.outcome,
        response,
      })
      return response
    })
  }

  async function dailyAttempts(playerId: string, dateKey: string): Promise<DailyAttempt[]> {
    const read = () =>
      db()
        .select({
          difficulty: dailyAttempt.difficulty,
          roundId: dailyAttempt.roundId,
          status: round.status,
          score: round.score,
          startedAt: round.startedAt,
          endsAt: round.endsAt,
          pausedAt: round.pausedAt,
        })
        .from(dailyAttempt)
        .innerJoin(round, eq(round.id, dailyAttempt.roundId))
        .where(and(eq(dailyAttempt.playerId, playerId), eq(dailyAttempt.dailyDate, dateKey)))
    let rows = await read()
    const t = clock.now()
    const overdue = rows.filter((r) =>
      isOverdue(
        {
          phase: r.status === 'playing' ? 'playing' : 'finished',
          startedAt: r.startedAt.getTime(),
          endsAt: r.endsAt?.getTime() ?? null,
          pausedAt: r.pausedAt?.getTime() ?? null,
        },
        t,
        submitGraceMs,
      ),
    )
    if (overdue.length > 0) {
      for (const r of overdue) await settleIfOverdue(r.roundId, playerId)
      rows = await read()
    }
    return rows.flatMap((r) =>
      isDifficulty(r.difficulty)
        ? [
            {
              difficulty: r.difficulty,
              roundId: r.roundId,
              // A Daily round is never abandoned (ADR-0010 §4): it is playing or finished.
              status: r.status === 'playing' ? ('playing' as const) : ('finished' as const),
              score: r.status === 'playing' ? null : r.score,
            },
          ]
        : [],
    )
  }

  return { start, get, act, results, sweep, dailyAttempts }
}
