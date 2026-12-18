import { z } from 'zod'

export const HealthResponse = z.object({ status: z.literal('ok') })
export type HealthResponse = z.infer<typeof HealthResponse>

// Public readiness is status only; dependency details are logged, never returned. 503 when not ready.
export const ReadyResponse = z.object({
  status: z.enum(['ready', 'not_ready']),
})
export type ReadyResponse = z.infer<typeof ReadyResponse>

export const PlayerProfile = z.object({
  username: z.string(),
  playerCode: z.string(),
  avatarId: z.string(),
})
export type PlayerProfile = z.infer<typeof PlayerProfile>

/** GET /api/v1/me (ADR-0009 §1). `streak` is null until streaks ship (M5e) and for players who never finished a Daily. */
export const MeResponse = z.object({
  playerId: z.uuid(),
  kind: z.enum(['guest', 'registered']),
  profile: PlayerProfile,
  streak: z
    .object({ current: z.number().int().min(0), longest: z.number().int().min(0) })
    .nullable(),
})
export type MeResponse = z.infer<typeof MeResponse>

/** ASCII letters, digits and underscore only, so look-alike characters can't impersonate another player. */
export const Username = z
  .string()
  .min(3)
  .max(20)
  .regex(/^[A-Za-z0-9_]+$/, 'letters, digits and underscore only')
export type Username = z.infer<typeof Username>

/** The avatar catalogue. Additive changes only; the Product Designer owns the list. */
export const AvatarId = z.enum(['default'])
export type AvatarId = z.infer<typeof AvatarId>

/** PATCH /api/v1/me/profile (ADR-0009 §1). At least one field. Responds with MeResponse. */
export const ProfileUpdateRequest = z
  .strictObject({ username: Username.optional(), avatarId: AvatarId.optional() })
  .refine((b) => b.username !== undefined || b.avatarId !== undefined, {
    message: 'nothing to update',
  })
export type ProfileUpdateRequest = z.infer<typeof ProfileUpdateRequest>

/**
 * GET /api/v1/me/export (ADR-0009 §7): every row the player owns, keyed by table name, with SQL column names.
 * Credential material (session token hashes) is left out.
 */
export const PlayerExport = z.object({
  format: z.literal('t10-export-v1'),
  exportedAt: z.iso.datetime(),
  playerId: z.uuid(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
})
export type PlayerExport = z.infer<typeof PlayerExport>

/** Test-only server clock control (ADR-0008 §6). Never registered when NODE_ENV=production. */
export const TestClockRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('set'), now: z.iso.datetime({ offset: true }) }),
  z.object({ action: z.literal('advance'), ms: z.number().int().min(0) }),
  z.object({ action: z.literal('reset') }),
])
export type TestClockRequest = z.infer<typeof TestClockRequest>

export const TestClockResponse = z.object({
  now: z.iso.datetime(),
  frozen: z.boolean(),
})
export type TestClockResponse = z.infer<typeof TestClockResponse>

// Rounds (ADR-0010 §1, §2). One-way door once shipped: additive changes only within /api/v1.

export const Difficulty = z.enum(['easy', 'medium', 'hard'])
export type Difficulty = z.infer<typeof Difficulty>

const CategoryId = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64)

/** POST /api/v1/rounds. Daily is always timed; its London date comes from the server clock, never the client. */
export const StartRoundRequest = z
  .discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('daily'), difficulty: Difficulty }),
    z.strictObject({
      mode: z.literal('unlimited'),
      difficulty: z.union([Difficulty, z.literal('mixed')]),
      categories: z.array(CategoryId).min(1).max(50),
      relaxed: z.boolean(),
    }),
  ])
  .meta({ id: 'StartRoundRequest' })
export type StartRoundRequest = z.infer<typeof StartRoundRequest>

/** Every mutating round call carries a client-generated UUID; a retry with the same key replays (ADR-0010 §1). */
export const IdempotencyHeaders = z.looseObject({ 'idempotency-key': z.uuid() })

export const RoundParams = z.object({ id: z.uuid() })

/** The player's own answer feedback (ADR-0005 chip). Never the other answers. */
export const Feedback = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ranked'),
    rank: z.number().int().min(1).max(10),
    matched: z.string(),
    points: z.number().int().min(1).max(10),
  }),
  z.object({ kind: z.literal('extra'), rank: z.number().int().min(11), points: z.literal(0) }),
  z.object({ kind: z.enum(['none', 'ambiguous']), points: z.literal(0) }),
])
export type Feedback = z.infer<typeof Feedback>

/**
 * A round as the player may see it before the end (ADR-0010 §2, §8): prompts, rank hints, categories and the
 * player's own feedback only. No answers, rankings, aliases or sources; serialisation strips anything else.
 */
export const RoundView = z
  .object({
    roundId: z.uuid(),
    mode: z.enum(['daily', 'unlimited']),
    dateKey: z.iso.date().nullable(),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
    timing: z.enum(['timed', 'relaxed']),
    durationMs: z.number().int().positive().nullable(),
    startedAt: z.iso.datetime(),
    endsAt: z.iso.datetime().nullable(),
    serverNow: z.iso.datetime(),
    status: z.enum(['playing', 'finished', 'abandoned']),
    endReason: z.enum(['completed', 'expired', 'ended']).nullable(),
    current: z.number().int().min(0).max(5),
    questions: z.array(
      z.object({
        position: z.number().int().min(0).max(5),
        questionId: z.string(),
        prompt: z.string(),
        rankHint: z.string(),
        categoryId: z.string(),
      }),
    ),
    slots: z.array(
      z.object({
        position: z.number().int().min(0).max(5),
        status: z.enum(['unanswered', 'skipped', 'answered']),
        skips: z.number().int().min(0),
        feedback: Feedback.nullable(),
      }),
    ),
    score: z.number().int().min(0).max(60),
  })
  .meta({ id: 'RoundView' })
export type RoundView = z.infer<typeof RoundView>

const Position = z.number().int().min(0).max(5)

/** Longest answer the server scores, after trimming (ADR-0010 §3); longer is 422 `answer_too_long`. */
export const ANSWER_MAX_LENGTH = 200
const AnswerText = z.string().max(1000)

/**
 * POST /api/v1/rounds/:id/actions (ADR-0010 §3), mirroring the reducer's RoundAction. `position` is the client's
 * view of `current`; a mismatch is 409 `stale_position`. The server's clock decides every time.
 */
export const RoundActionRequest = z
  .discriminatedUnion('type', [
    z.strictObject({ type: z.literal('SUBMIT'), position: Position, text: AnswerText }),
    z.strictObject({ type: z.literal('SKIP'), position: Position }),
    z.strictObject({ type: z.literal('GOTO'), position: Position, target: Position }),
    z.strictObject({ type: z.literal('FINISH') }),
    z.strictObject({ type: z.literal('EXPIRE'), position: Position, draft: AnswerText.optional() }),
  ])
  .meta({ id: 'RoundActionRequest' })
export type RoundActionRequest = z.infer<typeof RoundActionRequest>

const RevealAnswer = z.object({
  rank: z.number().int().min(1).max(20),
  canonical: z.string(),
  value: z.string().optional(),
})

/** One question of a finished round, revealed (ADR-0010 §8). The player's own answer sits beside the key. */
export const RoundResultQuestion = z.object({
  position: z.number().int().min(0).max(5),
  questionId: z.string(),
  prompt: z.string(),
  rankHint: z.string(),
  categoryId: z.string(),
  ranking: z.object({
    metric: z.string(),
    unit: z.string().optional(),
    order: z.enum(['desc', 'asc']),
    rankingEffectiveDate: z.string(),
    methodology: z.string(),
  }),
  answers: z.array(RevealAnswer).length(10),
  extraAnswers: z.array(RevealAnswer),
  sources: z.array(z.object({ title: z.string(), url: z.string(), sourceRetrievedOn: z.string() })),
  explanation: z.string().optional(),
  player: z.object({
    status: z.enum(['unanswered', 'skipped', 'answered']),
    input: z.string().nullable(),
    points: z.number().int().min(0).max(10),
    feedback: Feedback.nullable(),
  }),
})
export type RoundResultQuestion = z.infer<typeof RoundResultQuestion>

/** GET /api/v1/rounds/:id/results: the full reveal of a finished round (ADR-0010 §8). */
export const RoundResults = z
  .object({
    roundId: z.uuid(),
    mode: z.enum(['daily', 'unlimited']),
    dateKey: z.iso.date().nullable(),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
    timing: z.enum(['timed', 'relaxed']),
    endReason: z.enum(['completed', 'expired', 'ended']),
    score: z.number().int().min(0).max(60),
    finishedAt: z.iso.datetime(),
    questions: z.array(RoundResultQuestion).length(6),
  })
  .meta({ id: 'RoundResults' })
export type RoundResults = z.infer<typeof RoundResults>

/** RFC 9457 problem details. `type` is a stable slug such as `round_expired`. */
export const Problem = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int().min(400).max(599),
    detail: z.string().optional(),
    instance: z.string().optional(),
    errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    /** `daily_already_played`: the finished round; its results are at /api/v1/rounds/{roundId}/results. */
    roundId: z.uuid().optional(),
    /** `stale_position`, `round_expired`, `round_finished`: the round as it is now, for the client to adopt. */
    round: RoundView.optional(),
  })
  .meta({ id: 'Problem' })
export type Problem = z.infer<typeof Problem>
