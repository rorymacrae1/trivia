import { z } from 'zod'

export const HealthResponse = z.object({ status: z.literal('ok') })
export type HealthResponse = z.infer<typeof HealthResponse>

// Public readiness is status only; dependency details are logged, never returned. 503 when not ready.
export const ReadyResponse = z.object({
  status: z.enum(['ready', 'not_ready']),
})
export type ReadyResponse = z.infer<typeof ReadyResponse>

export const PlayerProfile = z.object({
  /** Shown in the main league. */
  username: z.string(),
  /** Shown in private leagues (ADR-0042). Absent from a server older than that. */
  privateName: z.string().optional(),
  playerCode: z.string(),
  avatarId: z.string(),
})
export type PlayerProfile = z.infer<typeof PlayerProfile>

/** The ways to sign in (ADR-0019 §2, ADR-0022). */
export const SignInMethod = z.enum(['google', 'apple', 'email'])
export type SignInMethod = z.infer<typeof SignInMethod>

/** GET /api/v1/me (ADR-0009 §1). `streak` is null until streaks ship (M5e) and for players who never finished a Daily. */
export const MeResponse = z.object({
  playerId: z.uuid(),
  kind: z.enum(['guest', 'registered']),
  profile: PlayerProfile,
  streak: z
    .object({ current: z.number().int().min(0), longest: z.number().int().min(0) })
    .nullable(),
  /** The logins attached to this player; empty for a guest. Defaulted, so a client can be newer than the server. */
  logins: z.array(SignInMethod).default([]),
})
export type MeResponse = z.infer<typeof MeResponse>

/** The avatar catalogue. Additive changes only; the Product Designer owns the list. */
export const AvatarId = z.enum(['default'])
export type AvatarId = z.infer<typeof AvatarId>

/**
 * A name a player types (ADR-0041): 3 to 16 plain letters and digits, starting with a letter, with 3 digits at most. So
 * no spaces, links, email addresses, phone numbers or birth years, and no letters that only look like others.
 */
export const PlayerName = z
  .string()
  .trim()
  .min(3)
  .max(16)
  .regex(/^[A-Za-z][A-Za-z0-9]*$/)
  .refine((name) => name.replace(/\D/g, '').length <= 3, 'At most 3 digits')
export type PlayerName = z.infer<typeof PlayerName>

/** Which leagues a name is for (ADR-0042): the main one, seen by strangers, or all the player's private ones. */
export const NameLeague = z.enum(['main', 'private'])
export type NameLeague = z.infer<typeof NameLeague>

/** POST /api/v1/me/name (ADR-0031): another made-up name, for the main league when not said. Responds with MeResponse. */
export const NameShuffleRequest = z.strictObject({ league: NameLeague.optional() })
export type NameShuffleRequest = z.infer<typeof NameShuffleRequest>

/** PUT /api/v1/me/name (ADR-0041), for the main league when not said. Responds with MeResponse. */
export const NameUpdateRequest = z.strictObject({
  username: PlayerName,
  league: NameLeague.optional(),
})
export type NameUpdateRequest = z.infer<typeof NameUpdateRequest>

/** POST /api/v1/private-leagues/name-reports (ADR-0041): a name on a board of one of the player's private leagues. */
/** POST /api/v1/league/name-reports (ADR-0041): a name on the board of the player's own league. */
export const NameReportRequest = z.strictObject({ username: z.string().min(1).max(20) })
export type NameReportRequest = z.infer<typeof NameReportRequest>

/**
 * PATCH /api/v1/me/profile (ADR-0009 §1). Responds with MeResponse. The username has its own routes: POST
 * /api/v1/me/name for another made-up one (ADR-0031), PUT for a typed one (ADR-0041).
 */
export const ProfileUpdateRequest = z.strictObject({ avatarId: AvatarId })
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

/** `catchup`: a past Daily played late, for practice (ADR-0029). `dateKey` is that Daily's date. */
const RoundMode = z.enum(['daily', 'catchup', 'unlimited'])

/** POST /api/v1/rounds. Daily is always timed; its London date comes from the server clock, never the client. */
export const StartRoundRequest = z
  .discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('daily'), difficulty: Difficulty }),
    z.strictObject({ mode: z.literal('catchup'), date: z.iso.date(), difficulty: Difficulty }),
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

/** What a miss on Hard took from the score so far (ADR-0035). Left out when it took nothing. */
const LostPoints = z.number().int().min(1).max(60).optional()

/** The player's own answer feedback (ADR-0005 chip). Never the other answers. */
export const Feedback = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ranked'),
    rank: z.number().int().min(1).max(10),
    matched: z.string(),
    points: z.number().int().min(1).max(10),
    /** The typed title fits several answers, and `matched` is the lowest-scoring one (ADR-0025). */
    shared: z.literal(true).optional(),
  }),
  z.object({
    kind: z.literal('extra'),
    rank: z.number().int().min(11),
    points: z.literal(0),
    lost: LostPoints,
  }),
  z.object({ kind: z.enum(['none', 'ambiguous']), points: z.literal(0), lost: LostPoints }),
])
export type Feedback = z.infer<typeof Feedback>

/** The one help an Easy or Medium round has used (ADR-0020). `clue` is the first letter of the #5 answer. */
export const RoundHelp = z.object({
  kind: z.enum(['retry', 'time', 'clue']),
  position: z.number().int().min(0).max(5),
  clue: z.string().max(2).optional(),
})
export type RoundHelp = z.infer<typeof RoundHelp>

/** The answer a round has had revealed (ADR-0055). The one answer a playing round shows; it can't be scored. */
export const RoundReveal = z.object({
  position: z.number().int().min(0).max(5),
  answer: z.object({ rank: z.number().int().min(1).max(5), canonical: z.string() }),
})
export type RoundReveal = z.infer<typeof RoundReveal>

/**
 * The last SUBMIT nearly fitted and was not scored (ADR-0033). `near` names one answer on the list, for the player
 * to confirm; it never says whether that answer scores. `vague` asks for another word. `revealed`
 * is the answer the question has already shown (ADR-0055).
 */
export const Suggestion = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('near'), text: z.string() }),
  z.object({ kind: z.literal('vague') }),
  z.object({ kind: z.literal('revealed'), text: z.string() }),
])
export type Suggestion = z.infer<typeof Suggestion>

/**
 * A round as the player may see it before the end (ADR-0010 §2, §8): prompts, rank hints, categories and the
 * player's own feedback only. No answers, rankings, aliases or sources; serialisation strips anything else.
 */
export const RoundView = z
  .object({
    roundId: z.uuid(),
    mode: RoundMode,
    dateKey: z.iso.date().nullable(),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
    timing: z.enum(['timed', 'relaxed']),
    durationMs: z.number().int().positive().nullable(),
    startedAt: z.iso.datetime(),
    /** Deadline including credited rests. While `pausedAt` is set the clock is stopped (ADR-0010 §3a). */
    endsAt: z.iso.datetime().nullable(),
    /**
     * Start of the running rest, or null: after an answer, or, when it equals `startedAt`, while the round waits for
     * its questions to be shown (CONTINUE starts the clock; ADR-0052). The deadline is `endsAt` plus the rest so far,
     * which counts for at most `restMaxMs`.
     */
    pausedAt: z.iso.datetime().nullable(),
    restMaxMs: z.number().int().positive(),
    /** Actions may carry `at` (ADR-0054). Absent from older servers, which refuse it. */
    creditsWaits: z.boolean().optional(),
    serverNow: z.iso.datetime(),
    status: z.enum(['playing', 'finished', 'abandoned']),
    endReason: z.enum(['completed', 'expired', 'ended', 'busted']).nullable(),
    current: z.number().int().min(0).max(5),
    questions: z.array(
      z.object({
        position: z.number().int().min(0).max(5),
        questionId: z.string(),
        prompt: z.string(),
        rankHint: z.string(),
        /** Background shown before answering ("More info"). Never names an answer. */
        explainer: z.string().optional(),
        categoryId: z.string(),
      }),
    ),
    slots: z.array(
      z.object({
        position: z.number().int().min(0).max(5),
        status: z.enum(['unanswered', 'skipped', 'answered']),
        skips: z.number().int().min(0),
        /** Easy: this question's second guess is used (ADR-0035). */
        retried: z.boolean().optional(),
        feedback: Feedback.nullable(),
      }),
    ),
    /** Points won less points `lost`; 0 for a round a miss wiped (`endReason` `busted`, before ADR-0035). */
    score: z.number().int().min(0).max(60),
    /**
     * Null until a help is used; absent in responses stored before ADR-0020. While playing, an answered slot at
     * `current` is a miss held open: RETRY takes the second guess, CONTINUE moves on.
     */
    help: RoundHelp.nullable().optional(),
    /** Null until used. A server that predates it leaves it out, and refuses `kind: 'reveal'`. */
    reveal: RoundReveal.nullable().optional(),
    /**
     * Only in the answer to the SUBMIT it is about; null in every other view. A server that predates it leaves it
     * out, and refuses `suggest`.
     */
    suggestion: Suggestion.nullable().optional(),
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
    z.strictObject({
      type: z.literal('SUBMIT'),
      position: Position,
      text: AnswerText,
      /** The client can show a `suggestion`: don't score an answer that nearly fits (ADR-0033). */
      suggest: z.literal(true).optional(),
      /** When the player locked it in, on the server's clock: the send isn't play time (ADR-0054). */
      at: z.iso.datetime().optional(),
    }),
    z.strictObject({ type: z.literal('SKIP'), position: Position }),
    z.strictObject({ type: z.literal('GOTO'), position: Position, target: Position }),
    z.strictObject({ type: z.literal('FINISH') }),
    /** Ends the rest after an answer (ADR-0010 §3a). Any other action ends it too. */
    z.strictObject({
      type: z.literal('CONTINUE'),
      position: Position,
      /** When the result appeared on screen: the rest runs from then (ADR-0054). */
      at: z.iso.datetime().optional(),
    }),
    /** Uses a help on this question (ADR-0020, ADR-0055). `clue` is from apps opened before `reveal` replaced it. */
    z.strictObject({
      type: z.literal('HELP'),
      position: Position,
      kind: z.enum(['time', 'clue', 'reveal']),
    }),
    /** Takes the second guess a held miss offers (ADR-0020). */
    z.strictObject({
      type: z.literal('RETRY'),
      position: Position,
      at: z.iso.datetime().optional(),
    }),
    z.strictObject({
      type: z.literal('EXPIRE'),
      position: Position,
      draft: AnswerText.optional(),
      at: z.iso.datetime().optional(),
    }),
  ])
  .meta({ id: 'RoundActionRequest' })
export type RoundActionRequest = z.infer<typeof RoundActionRequest>

const RevealAnswer = z.object({
  rank: z.number().int().min(1),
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
    mode: RoundMode,
    dateKey: z.iso.date().nullable(),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
    timing: z.enum(['timed', 'relaxed']),
    durationMs: z.number().int().positive().nullable(),
    startedAt: z.iso.datetime(),
    endReason: z.enum(['completed', 'expired', 'ended', 'busted']),
    score: z.number().int().min(0).max(60),
    finishedAt: z.iso.datetime(),
    /** Rest after answers (ADR-0010 §3a), which does not count as time used. */
    pausedMs: z.number().int().min(0),
    questions: z.array(RoundResultQuestion).length(6),
  })
  .meta({ id: 'RoundResults' })
export type RoundResults = z.infer<typeof RoundResults>

/** One Daily difficulty for the player today (ADR-0010 §1). `score` is null unless finished; a finished 0 is 0. */
export const DailyDifficultyStatus = z.object({
  /** False when no challenge is published for this difficulty today: starting it would be 409. */
  published: z.boolean(),
  status: z.enum(['not-played', 'playing', 'finished']),
  roundId: z.uuid().nullable(),
  score: z.number().int().min(0).max(60).nullable(),
})

/** GET /api/v1/daily/today. Never creates a player; without a session everything is not played. No questions. */
export const DailyToday = z
  .object({
    /** Europe/London date (ADR-0007), from the server clock. */
    dateKey: z.iso.date(),
    serverNow: z.iso.datetime(),
    nextResetAt: z.iso.datetime(),
    difficulties: z.object({
      easy: DailyDifficultyStatus,
      medium: DailyDifficultyStatus,
      hard: DailyDifficultyStatus,
    }),
    /** ADR-0010 §6: `current` is 0 once playing today can't carry the streak on (ADR-0044). */
    streak: z.object({
      current: z.number().int().min(0),
      longest: z.number().int().min(0),
      /** Yesterday was missed and the streak carries over it (ADR-0044). Absent from an older server. */
      rested: z.boolean().optional(),
    }),
  })
  .meta({ id: 'DailyToday' })
export type DailyToday = z.infer<typeof DailyToday>

/**
 * GET /api/v1/daily/catch-up (ADR-0029): the last few Dailies and what the player did with each level, on the day or
 * since. Newest first, without days that had no Daily. Never creates a player. No questions.
 */
export const CatchUp = z
  .object({
    days: z.array(
      z.object({
        dateKey: z.iso.date(),
        difficulties: z.object({
          easy: DailyDifficultyStatus,
          medium: DailyDifficultyStatus,
          hard: DailyDifficultyStatus,
        }),
      }),
    ),
  })
  .meta({ id: 'CatchUp' })
export type CatchUp = z.infer<typeof CatchUp>

/** GET /api/v1/daily/distribution query (ADR-0017 §6). `date` defaults to today's London date. */
export const DistributionQuery = z.object({
  date: z.iso.date().optional(),
  difficulty: z.enum(['easy', 'medium', 'hard', 'combined']),
})
export type DistributionQuery = z.infer<typeof DistributionQuery>

/**
 * GET /api/v1/daily/distribution (ADR-0017): how many players finished a London Daily with each score, and where
 * the viewer landed. Counts only, no player is identifiable. `buckets[s]` is the number of players who scored `s`.
 * Everything but `date`, `difficulty` and `max` is null until the viewer has finished that difficulty (`combined`:
 * all three), and `cohort` and `buckets` stay null while fewer than 50 players have finished.
 */
export const ScoreDistribution = z
  .object({
    date: z.iso.date(),
    difficulty: z.enum(['easy', 'medium', 'hard', 'combined']),
    max: z.number().int().min(1),
    cohort: z.number().int().min(0).nullable(),
    /** Finishers needed before the curve and percentile show: 50 in production (ADR-0017 §4, §10). */
    minCohort: z.number().int().min(1),
    buckets: z.array(z.number().int().min(0)).nullable(),
    you: z
      .object({
        score: z.number().int().min(0),
        /** "Better than N% of players"; null below 50 finishers. */
        beatPercent: z.number().int().min(0).max(99).nullable(),
        /** "Top M%" (`100 − beatPercent`, at least 1); null below 50 finishers. */
        topPercent: z.number().int().min(1).max(100).nullable(),
        /** `banded`: floored to a multiple of 5 (50–499 finishers). `exact` from 500. */
        detail: z.enum(['none', 'banded', 'exact']),
      })
      .nullable(),
  })
  .meta({ id: 'ScoreDistribution' })
export type ScoreDistribution = z.infer<typeof ScoreDistribution>

export const DayRevealQuery = z.object({
  date: z.iso.date(),
  difficulty: z.enum(['easy', 'medium', 'hard']),
})
export type DayRevealQuery = z.infer<typeof DayRevealQuery>

const RevealPick = z.object({
  rank: z.number().int().min(1).max(10),
  canonical: z.string(),
  /** Share of the day's players whose answer scored this rank, rounded. */
  percent: z.number().int().min(0).max(100),
})

/**
 * GET /api/v1/daily/reveal (ADR-0026): for each question of a closed London Daily, the Top 10 answer most players
 * found and the one fewest found. Canonical answers and rounded shares only, never typed text. Questions come back in
 * later Dailies, so it is only for a player who finished that difficulty on the day (they have seen the answers):
 * `players` and `questions` are null until then, for a day not yet over, and below `minCohort` players.
 */
export const DayReveal = z
  .object({
    date: z.iso.date(),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    minCohort: z.number().int().min(1),
    players: z.number().int().min(0).nullable(),
    questions: z
      .array(
        z.object({
          position: z.number().int().min(0).max(5),
          prompt: z.string(),
          most: RevealPick.nullable(),
          least: RevealPick,
        }),
      )
      .nullable(),
  })
  .meta({ id: 'DayReveal' })
export type DayReveal = z.infer<typeof DayReveal>

/**
 * GET /api/v1/me/percentiles (ADR-0017 §9): the player's placement on their final Daily days (at least two days old,
 * so the day's counts no longer move), newest first, at most 30. Only days with all three difficulties finished.
 * `beatPercent` and `topPercent` are null for a day whose cohort was below 50 finishers.
 */
export const PercentileHistory = z
  .object({
    days: z.array(
      z.object({
        date: z.iso.date(),
        /** Combined score, 0–180. */
        score: z.number().int().min(0).max(180),
        beatPercent: z.number().int().min(0).max(99).nullable(),
        topPercent: z.number().int().min(1).max(100).nullable(),
        detail: z.enum(['none', 'banded', 'exact']),
      }),
    ),
  })
  .meta({ id: 'PercentileHistory' })
export type PercentileHistory = z.infer<typeof PercentileHistory>

/** GET /api/v1/categories: active categories in display order, with verified question counts (ADR-0010 §1). */
export const CategoriesResponse = z
  .object({
    categories: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        questions: z.object({
          easy: z.number().int().min(0),
          medium: z.number().int().min(0),
          hard: z.number().int().min(0),
          total: z.number().int().min(0),
        }),
      }),
    ),
  })
  .meta({ id: 'CategoriesResponse' })
export type CategoriesResponse = z.infer<typeof CategoriesResponse>

const RoundSource = z.enum(['live', 'import'])

/** GET /api/v1/me/history query (ADR-0010 §1). `cursor` is the opaque `nextCursor` of the previous page. */
export const HistoryQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

/** One finished round in the player's history: what the round list shows, without the reveal. */
export const HistoryItem = z.object({
  roundId: z.uuid(),
  /** `import` for rounds brought over from the prototype's local history (ADR-0009 §6). */
  source: RoundSource,
  mode: RoundMode,
  dateKey: z.iso.date().nullable(),
  difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
  timing: z.enum(['timed', 'relaxed']),
  durationMs: z.number().int().positive().nullable(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  endReason: z.enum(['completed', 'expired', 'ended', 'busted']),
  score: z.number().int().min(0).max(60),
  maxScore: z.number().int().min(0).max(60),
  /** As `roundBreakdown` in packages/domain. */
  breakdown: z.object({
    correct: z.number().int().min(0),
    incorrect: z.number().int().min(0),
    skipped: z.number().int().min(0),
    elapsedMs: z.number().int().min(0),
  }),
})
export type HistoryItem = z.infer<typeof HistoryItem>

/** Newest first. Keyset-paged, so rounds finishing while paging never shift or repeat a page. */
export const HistoryPage = z
  .object({ items: z.array(HistoryItem), nextCursor: z.string().nullable() })
  .meta({ id: 'HistoryPage' })
export type HistoryPage = z.infer<typeof HistoryPage>

const Count = z.number().int().min(0)
const DifficultyStats = z.object({
  rounds: Count,
  averageScore: z.number().min(0),
  bestScore: Count,
  averageTimeUsedMs: z.number().min(0),
  averageTimeLeftMs: z.number().min(0),
})

/** GET /api/v1/me/stats: `computeStats` (packages/domain) over the player's finished rounds (ADR-0010 §1). */
export const PlayerStats = z
  .object({
    /** The Europe/London date the streak fields are relative to. */
    dateKey: z.iso.date(),
    rounds: Count,
    relaxedRounds: Count,
    totalScore: Count,
    averageScore: z.number().min(0),
    bestScore: Count,
    byDifficulty: z.object({
      easy: DifficultyStats,
      medium: DifficultyStats,
      hard: DifficultyStats,
    }),
    byCategory: z.record(
      z.string(),
      z.object({
        questions: Count,
        scored: Count,
        points: Count,
        averagePoints: z.number().min(0),
      }),
    ),
    /** Live Daily dates with all three difficulties finished. */
    dailiesCompleted: Count,
    /** Live Daily rounds only: imported rounds never count towards streaks (ADR-0009 §6). */
    daily: z.object({
      daysPlayed: Count,
      currentStreak: Count,
      longestStreak: Count,
      playedToday: z.boolean(),
      lastPlayedOn: z.iso.date().nullable(),
    }),
  })
  .meta({ id: 'PlayerStats' })
export type PlayerStats = z.infer<typeof PlayerStats>

/** Most results one import may carry (ADR-0009 §6); the prototype keeps at most 500. */
export const IMPORT_MAX_RESULTS = 500
/** ADR-0009 §6 body limit for POST /api/v1/me/import. */
export const IMPORT_MAX_BYTES = 1_048_576

/**
 * One prototype `RoundResult` as stored in `t10:v1:history` / `t10:v1:daily`. Only the shape is checked here;
 * the server re-scores every answer and ignores the client's points and score.
 */
export const ImportRoundResult = z.object({
  roundId: z.string().min(1).max(100),
  mode: RoundMode,
  dateKey: z.string().max(20).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
  timing: z.enum(['timed', 'relaxed']),
  durationMs: z.number().nullable(),
  startedAt: z.number(),
  finishedAt: z.number(),
  pausedMs: z.number().optional(),
  endReason: z.enum(['completed', 'expired', 'ended', 'busted']),
  score: z.number(),
  maxScore: z.number(),
  questionIds: z.array(z.string().max(100)).max(10),
  records: z
    .array(
      z.object({
        questionId: z.string().max(100),
        input: z.string().max(1000),
        result: z.looseObject({
          kind: z.enum(['ranked', 'extra', 'ambiguous', 'none', 'skipped', 'unanswered']),
        }),
        points: z.number(),
        /** Set on a miss that took points on Hard (ADR-0035). The server works out the amount again. */
        lost: z.number().optional(),
        atMs: z.number(),
        skips: z.number(),
      }),
    )
    .max(10),
})
export type ImportRoundResult = z.infer<typeof ImportRoundResult>

/** POST /api/v1/me/import (ADR-0009 §6): one-time import of the prototype's local history. */
export const ImportRequest = z
  .strictObject({
    format: z.literal('t10-local-v2'),
    results: z.array(ImportRoundResult).max(IMPORT_MAX_RESULTS),
  })
  .meta({ id: 'ImportRequest' })
export type ImportRequest = z.infer<typeof ImportRequest>

/**
 * `imported` + `alreadyImported` + `rejected.length` = `received`. A repeat of the same results is a no-op that
 * reports them as `alreadyImported`, so a retried request is safe.
 */
export const ImportResponse = z
  .object({
    received: Count,
    imported: Count,
    alreadyImported: Count,
    rejected: z.array(
      z.object({
        /** Index into `results`. */
        index: Count,
        roundId: z.string(),
        reason: z.enum(['unknown_question', 'invalid']),
        detail: z.string(),
      }),
    ),
  })
  .meta({ id: 'ImportResponse' })
export type ImportResponse = z.infer<typeof ImportResponse>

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
    /** `bot_check_required`: the public Turnstile key to run the check with (ADR-0024). */
    siteKey: z.string().optional(),
  })
  .meta({ id: 'Problem' })
export type Problem = z.infer<typeof Problem>

/** Carries the token that answers a 403 `bot_check_required`. Each token works once. */
export const BOT_CHECK_HEADER = 'x-bot-check'

// Sign-in and leagues (ADR-0019).

/** GET /api/v1/features: what this server has switched on, so the client can hide the rest. No player data. */
export const Features = z
  .object({
    leagues: z.boolean(),
    /** Leagues above Bronze, and moving between them (ADR-0049). Absent from older servers; treated as off. */
    leagueTiers: z.boolean().optional(),
    /** Sign-in providers with credentials configured. Empty: guests only. */
    signIn: z.array(SignInMethod),
    /**
     * Daily reminders by web push (ADR-0028): the server's public VAPID key, or null when off. Absent from servers
     * older than reminders, which means off.
     */
    reminderKey: z.string().nullable().optional(),
    /** Achievements (ADR-0045). Absent from older servers, which means off. */
    achievements: z.boolean().optional(),
    /**
     * The public Turnstile key, or null when the bot check is off, so the browser can run the check before it is asked
     * for (ADR-0053). Absent from older servers: the key then comes with the refusal.
     */
    botCheckKey: z.string().nullable().optional(),
  })
  .meta({ id: 'Features' })
export type Features = z.infer<typeof Features>

/**
 * GET /api/v1/me/achievements (ADR-0045). Ids are plain strings: a client skips one it doesn't know, so the server can
 * gain an achievement first.
 */
export const Achievements = z
  .object({
    /** Oldest first. `seen`: already shown to the player on some device. */
    earned: z.array(z.object({ id: z.string(), earnedAt: z.iso.datetime(), seen: z.boolean() })),
    /** Totals only. Streaks are never here, so no screen can count down to one. */
    progress: z.array(
      z.object({
        id: z.string(),
        current: z.number().int().min(0),
        target: z.number().int().min(1),
      }),
    ),
    /**
     * How far each medal has got (ADR-0048). The tiers earned are in `earned`, as `medal-<medal>-<tier>`. Absent from
     * older servers.
     */
    medals: z.array(z.object({ id: z.string(), count: z.number().int().min(0) })).optional(),
    /** The medals shown beside the player's name in private leagues, in their order (ADR-0048 §8). */
    shownMedals: z.array(z.string()).optional(),
  })
  .meta({ id: 'Achievements' })
export type Achievements = z.infer<typeof Achievements>

/** POST /api/v1/me/achievements/seen: the ones just shown. */
export const AchievementsSeen = z
  .object({
    ids: z
      .array(z.string().regex(/^[a-z0-9-]{1,40}$/))
      .min(1)
      .max(100),
  })
  .meta({ id: 'AchievementsSeen' })
export type AchievementsSeen = z.infer<typeof AchievementsSeen>

/** How many medals a player can show beside their name (ADR-0048 §8). */
export const SHOWN_MEDALS_MAX = 3

/** PUT /api/v1/me/medals/shown: all of them, in the order to show them. Empty shows none. */
export const ShownMedalsRequest = z
  .strictObject({
    ids: z
      .array(z.string().regex(/^[a-z0-9-]{1,40}$/))
      .max(SHOWN_MEDALS_MAX)
      .refine((ids) => new Set(ids).size === ids.length, 'Each medal once'),
  })
  .meta({ id: 'ShownMedalsRequest' })
export type ShownMedalsRequest = z.infer<typeof ShownMedalsRequest>

/** PUT /api/v1/me/reminder (ADR-0028): a browser push subscription and the London hour to be reminded at. */
export const ReminderRequest = z
  .object({
    endpoint: z.url().max(1000),
    keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
    hour: z.number().int().min(0).max(23),
  })
  .meta({ id: 'ReminderRequest' })
export type ReminderRequest = z.infer<typeof ReminderRequest>

export const ReminderRemove = z
  .object({ endpoint: z.url().max(1000) })
  .meta({ id: 'ReminderRemove' })
export type ReminderRemove = z.infer<typeof ReminderRemove>

/**
 * The page to return to after signing in. A fixed list, so the callback can never redirect elsewhere: `home` is
 * `/`, `daily` is `/daily`, and the rest are `/<value>`.
 */
export const SignInReturnTo = z.enum(['home', 'daily', 'league', 'stats', 'settings', 'challenge'])
export type SignInReturnTo = z.infer<typeof SignInReturnTo>

/**
 * POST /api/v1/auth/{google,apple}/start. The client then navigates to `url`, at the provider. `link`: add this login
 * to the signed-in player instead of signing in with it.
 */
export const SignInStartRequest = z.strictObject({
  returnTo: SignInReturnTo,
  link: z.boolean().default(false),
})
export type SignInStartRequest = z.input<typeof SignInStartRequest>
export const SignInStartResponse = z.object({ url: z.url() })
export type SignInStartResponse = z.infer<typeof SignInStartResponse>

/** POST /api/v1/auth/email/start: send a six-digit code. The same answer whether or not the address has an account. */
export const EmailCodeRequest = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
})
export type EmailCodeRequest = z.infer<typeof EmailCodeRequest>
export const EmailCodeResponse = z.object({ expiresInSeconds: z.number().int().positive() })
export type EmailCodeResponse = z.infer<typeof EmailCodeResponse>

/** POST /api/v1/auth/email/verify. 400 `code_wrong` may be tried again; `code_expired` needs a new code. */
export const EmailVerifyRequest = z.strictObject({
  code: z.string().regex(/^\d{6}$/, 'six digits'),
  returnTo: SignInReturnTo,
  link: z.boolean().default(false),
})
export type EmailVerifyRequest = z.input<typeof EmailVerifyRequest>
/** The page to load next, on this site, with `?signin=` as after Google. */
export const EmailVerifyResponse = z.object({ location: z.string() })
export type EmailVerifyResponse = z.infer<typeof EmailVerifyResponse>

/**
 * How the callback reports back, as `?signin=` on the return page. `linked`: this guest, or a new player, is now
 * registered. `existing`: signed in to a player that already had this login. `added`: the login now also opens the
 * signed-in player. `taken`: it already opens another player, so nothing changed. `already`: this player already has
 * a login of that kind (one per provider), so nothing changed. `cancelled`: the player said no.
 * `busy`: too many sign-ins from this network just now (rate limit).
 */
export const SignInResult = z.enum([
  'linked',
  'existing',
  'added',
  'taken',
  'already',
  'cancelled',
  'busy',
  'failed',
])
export type SignInResult = z.infer<typeof SignInResult>

export const LeagueTier = z.enum(['bronze', 'silver', 'gold', 'platinum', 'diamond'])
export type LeagueTier = z.infer<typeof LeagueTier>
export const LeagueOutcome = z.enum(['promoted', 'stayed', 'relegated'])
export type LeagueOutcome = z.infer<typeof LeagueOutcome>

/** The league week, Monday to Sunday (ADR-0046). */
const LeagueWeek = z.object({
  /** First and last day, London dates. */
  firstDate: z.iso.date(),
  lastDate: z.iso.date(),
  endsAt: z.iso.datetime(),
})

/** One place in the league. Names only: no player id or player code of anyone. */
export const LeagueStanding = z.object({
  rank: z.number().int().min(1),
  username: z.string(),
  avatarId: z.string(),
  points: z.number().int().min(0),
  daysPlayed: z.number().int().min(0).max(31),
  you: z.boolean(),
  /** What happens to this place if the week ended now. */
  outcome: LeagueOutcome,
})
export type LeagueStanding = z.infer<typeof LeagueStanding>

/** One place on a difficulty's board: a standing without `outcome`, because only Overall moves anyone. */
export const LeagueBoardStanding = LeagueStanding.omit({ outcome: true })
export type LeagueBoardStanding = z.infer<typeof LeagueBoardStanding>

/** The league ranked by one difficulty's Daily points (ADR-0019 §7). Same players, same week. */
export const LeagueBoards = z.object({
  easy: z.array(LeagueBoardStanding),
  medium: z.array(LeagueBoardStanding),
  hard: z.array(LeagueBoardStanding),
})
export type LeagueBoards = z.infer<typeof LeagueBoards>

/**
 * One place on a view beyond this week (ADR-0037). `value` is what the view ranks by: points, or points per day played
 * (one decimal). `daysPlayed` counts Dailies since joining; on `today` it is 0 or 1.
 */
export const LeagueRecordStanding = z.object({
  rank: z.number().int().min(1),
  username: z.string(),
  avatarId: z.string(),
  value: z.number().min(0),
  daysPlayed: z.number().int().min(0),
  you: z.boolean(),
})
export type LeagueRecordStanding = z.infer<typeof LeagueRecordStanding>

/** The same players as this week's league, ranked over other periods (ADR-0037). None of these moves anyone. */
export const LeagueRecords = z.object({
  today: z.array(LeagueRecordStanding),
  allTime: z.array(LeagueRecordStanding),
  average: z.array(LeagueRecordStanding),
})
export type LeagueRecords = z.infer<typeof LeagueRecords>

/** The same views, each ranked by one difficulty's Daily points (ADR-0046). */
export const LeagueLevelRecords = z.object({
  easy: LeagueRecords,
  medium: LeagueRecords,
  hard: LeagueRecords,
})
export type LeagueLevelRecords = z.infer<typeof LeagueLevelRecords>

/** How the player's previous week ended, once it is settled. `tier` is the league they played in. */
export const LastLeagueWeek = z.object({
  tier: LeagueTier,
  rank: z.number().int().min(1),
  points: z.number().int().min(0),
  outcome: LeagueOutcome,
  /** ADR-0024 §3. `held`: the score is being checked and hasn't moved the player yet. `upheld`: it didn't count. */
  review: z.enum(['held', 'upheld']).optional(),
})
export type LastLeagueWeek = z.infer<typeof LastLeagueWeek>

/** The tables of one league: its players over every view, and by every difficulty. */
const LeagueTables = z.object({
  tier: LeagueTier,
  /** Overall: every difficulty's points, and the only order that moves anyone up or down. */
  standings: z.array(LeagueStanding),
  /** Each difficulty on its own. Absent from a server older than ADR-0019 §7. */
  boards: LeagueBoards.optional(),
  /** Today, all time and average per day. Absent from a server older than ADR-0037. */
  records: LeagueRecords.optional(),
  /** `records` for each difficulty on its own. Absent from a server older than ADR-0046. */
  levelRecords: LeagueLevelRecords.optional(),
  /** The names here that a player typed, for "Report a name". Absent from a server older than ADR-0041. */
  reportableNames: z.array(z.string()).optional(),
})

/** GET /api/v1/league (ADR-0019 §6). */
export const LeagueView = z
  .discriminatedUnion('status', [
    z.object({ status: z.literal('off') }),
    /** A guest, or nobody: leagues are for registered players. */
    z.object({ status: z.literal('sign-in') }),
    /** Registered but not in leagues. `username` is what others would see. */
    z.object({ status: z.literal('not-joined'), username: z.string() }),
    /** Joined, with no league this week yet. `placing`: a Daily is in and the place follows shortly. */
    z.object({
      status: z.literal('waiting'),
      reason: z.enum(['play', 'placing']),
      tier: LeagueTier,
      week: LeagueWeek,
      lastWeek: LastLeagueWeek.nullable(),
      /** The player joined leagues this week. Absent from a server older than this field. */
      firstWeek: z.boolean().optional(),
      /** When last week's results are due. Only while they are still being added up (ADR-0047). */
      resultsAt: z.iso.datetime().optional(),
      /** The player's league of last week, to look at meanwhile (ADR-0047). `final` once its results are in. */
      lastTable: LeagueTables.extend({ final: z.boolean() }).optional(),
    }),
    LeagueTables.extend({
      status: z.literal('active'),
      week: LeagueWeek,
      lastWeek: LastLeagueWeek.nullable(),
      /** The player joined leagues this week. Absent from a server older than this field. */
      firstWeek: z.boolean().optional(),
    }),
  ])
  .meta({ id: 'LeagueView' })
export type LeagueView = z.infer<typeof LeagueView>

/** The code of an invite, in its stored form (`parseInviteCode` in `@t10/domain`). */
const InviteCode = z.string().regex(/^[2-9B-Z]{8}$/)

/** GET /api/v1/private-leagues (ADR-0040): the ones the player is in. */
export const PrivateLeagueList = z
  .discriminatedUnion('status', [
    z.object({ status: z.literal('off') }),
    z.object({ status: z.literal('sign-in') }),
    z.object({
      status: z.literal('ready'),
      leagues: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          players: z.number().int().min(1),
          /** The player's place this week. */
          rank: z.number().int().min(1),
        }),
      ),
    }),
  ])
  .meta({ id: 'PrivateLeagueList' })
export type PrivateLeagueList = z.infer<typeof PrivateLeagueList>

/** `medals`: the ones the player chose to show here, with the highest tier of each (ADR-0048 §8). Only in private leagues. */
export const PrivateLeagueStanding = LeagueRecordStanding.extend({
  medals: z.array(z.object({ id: z.string(), tier: z.string() })).optional(),
})
export type PrivateLeagueStanding = z.infer<typeof PrivateLeagueStanding>

/** `season` is the league week (ADR-0046), under the name installed apps read. */
const PrivateLeagueBoards = z.object({
  season: z.array(PrivateLeagueStanding),
  today: z.array(PrivateLeagueStanding),
  allTime: z.array(PrivateLeagueStanding),
  average: z.array(PrivateLeagueStanding),
})

/** One private league, to a player in it. Every view ranks the same players; none of them moves anyone. */
export const PrivateLeague = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** The same week as the main league. */
    week: LeagueWeek,
    boards: PrivateLeagueBoards,
    /** `boards` for each difficulty on its own. Absent from a server older than ADR-0046. */
    levels: z
      .object({ easy: PrivateLeagueBoards, medium: PrivateLeagueBoards, hard: PrivateLeagueBoards })
      .optional(),
    /** Typed names in these leagues, other than the player's own (ADR-0041): what "Report a name" offers. */
    reportableNames: z.array(z.string()).optional(),
    /** Only to the organiser: the player who has been in it longest. */
    organiser: z
      .object({
        code: InviteCode,
        /** The others. `memberId` names a place in this league, not a player. */
        members: z.array(z.object({ memberId: z.uuid(), username: z.string() })),
      })
      .nullable(),
  })
  .meta({ id: 'PrivateLeague' })
export type PrivateLeague = z.infer<typeof PrivateLeague>

/**
 * A name an organiser types for a private league. Letters, digits and single spaces, 3 to 24 characters. What it may not
 * say is checked on the server, as for player names (ADR-0041).
 */
export const PrivateLeagueName = z
  .string()
  .trim()
  .min(3)
  .max(24)
  .regex(/^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/, 'Letters, numbers and single spaces only')
export type PrivateLeagueName = z.infer<typeof PrivateLeagueName>

/** POST /api/v1/private-leagues. A blank name gives a made-up one. */
export const PrivateLeagueCreateRequest = z.strictObject({ name: PrivateLeagueName.optional() })
export type PrivateLeagueCreateRequest = z.infer<typeof PrivateLeagueCreateRequest>

/** POST /api/v1/private-leagues/:leagueId/name: the organiser's new name. */
export const PrivateLeagueNameRequest = z.strictObject({ name: PrivateLeagueName })
export type PrivateLeagueNameRequest = z.infer<typeof PrivateLeagueNameRequest>

/** POST /api/v1/private-leagues/invite and /join. In the body, so a code is never in an address or a log. */
export const PrivateLeagueInviteRequest = z.strictObject({ code: InviteCode })
export type PrivateLeagueInviteRequest = z.infer<typeof PrivateLeagueInviteRequest>

/** What an invite is to, before joining. Nobody's name: those are for players in the league. */
export const PrivateLeagueInvite = z
  .object({
    name: z.string(),
    players: z.number().int().min(1),
    full: z.boolean(),
    /** The league, when the player is already in it. */
    joinedId: z.uuid().nullable(),
  })
  .meta({ id: 'PrivateLeagueInvite' })
export type PrivateLeagueInvite = z.infer<typeof PrivateLeagueInvite>

/** How a visit started, and whether this browser has played before (ADR-0034). */
export const VisitKind = z.enum([
  'new_share',
  'new_challenge',
  'new_reminder',
  'new_app',
  'new_other',
  'returning_share',
  'returning_challenge',
  'returning_reminder',
  'returning_app',
  'returning_other',
])
export type VisitKind = z.infer<typeof VisitKind>

const questionDetail = z.string().min(1).max(100)

/**
 * POST /api/v1/usage (ADR-0034): one more of something used today. Every value is from a fixed list or a question id,
 * so nothing typed and nothing about the player can be sent.
 */
export const UsageEvent = z
  .discriminatedUnion('event', [
    z.object({ event: z.literal('visit'), detail: VisitKind }),
    /** The first round started in a visit, with the visit's own kind. */
    z.object({ event: z.literal('visit_played'), detail: VisitKind }),
    z.object({ event: z.literal('score_shared'), detail: z.enum(['text', 'image', 'challenge']) }),
    z.object({
      event: z.literal('reminder'),
      detail: z.enum(['offered', 'set', 'blocked', 'stopped']),
    }),
    z.object({ event: z.literal('install'), detail: z.enum(['offered', 'installed']) }),
    /** `offered`, or the way a player chose to sign in. */
    z.object({
      event: z.literal('sign_in'),
      detail: z.enum(['offered', 'google', 'apple', 'email']),
    }),
    /** ADR-0045: the results card was shown, or the page opened. Never which achievements. */
    z.object({ event: z.literal('achievements'), detail: z.enum(['shown', 'opened']) }),
    z.object({ event: z.literal('more_info'), detail: questionDetail }),
    z.object({ event: z.literal('question_flagged'), detail: questionDetail }),
  ])
  .meta({ id: 'UsageEvent' })
export type UsageEvent = z.infer<typeof UsageEvent>

/** Longest title and description of a problem report, as typed and as kept (ADR-0038). */
export const REPORT_TITLE_MAX = 100
export const REPORT_DETAILS_MAX = 1000

/** The page a player was on when they chose "Report a problem". A fixed list, so an address is never sent. */
export const ReportPage = z.enum([
  'home',
  'daily',
  'play_more',
  'round',
  'results',
  'stats',
  'league',
  'settings',
  'other',
])
export type ReportPage = z.infer<typeof ReportPage>

export const ReportDevice = z.enum(['iphone_ipad', 'android', 'windows', 'mac', 'other'])
export type ReportDevice = z.infer<typeof ReportDevice>

/** POST /api/v1/problem-reports (ADR-0038). The two typed fields are untrusted wherever they are read. */
export const ProblemReportRequest = z
  .strictObject({
    title: z.string().trim().min(1).max(REPORT_TITLE_MAX),
    details: z.string().trim().min(1).max(REPORT_DETAILS_MAX),
    page: ReportPage,
    device: ReportDevice,
    /** Opened from the Home Screen or as an installed app. */
    installed: z.boolean(),
    /** The commit the site was built from. */
    version: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/)
      .nullable(),
  })
  .meta({ id: 'ProblemReportRequest' })
export type ProblemReportRequest = z.infer<typeof ProblemReportRequest>
