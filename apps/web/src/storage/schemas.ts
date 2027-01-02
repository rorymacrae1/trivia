import { z } from 'zod'
import type { AnswerResult, RoundResult, RoundSnapshot } from '@t10/domain'

const kinds = new Set(['ranked', 'extra', 'ambiguous', 'none', 'skipped', 'unanswered'])

const isAnswerResult = (v: unknown): v is AnswerResult => {
  if (typeof v !== 'object' || v === null || !('kind' in v)) return false
  if (typeof v.kind !== 'string' || !kinds.has(v.kind)) return false
  if (v.kind === 'ranked' || v.kind === 'extra') {
    const e = 'entry' in v ? v.entry : null
    return (
      'rank' in v &&
      typeof v.rank === 'number' &&
      typeof e === 'object' &&
      e !== null &&
      'canonical' in e &&
      typeof e.canonical === 'string'
    )
  }
  if (v.kind === 'ambiguous') return 'candidates' in v && Array.isArray(v.candidates)
  return true
}

const difficulty = z.enum(['easy', 'medium', 'hard', 'mixed'])
const record = z.object({
  questionId: z.string(),
  input: z.string(),
  result: z.custom<AnswerResult>(isAnswerResult),
  points: z.number(),
  lost: z.number().optional(),
  atMs: z.number(),
  skips: z.number(),
})
const slot = z.object({
  status: z.enum(['unanswered', 'skipped', 'answered']),
  skips: z.number(),
  lastSkipAtMs: z.number().nullable(),
  retried: z.boolean().optional(),
  record: record.nullable(),
})
const base = {
  roundId: z.string(),
  mode: z.enum(['daily', 'catchup', 'unlimited']),
  dateKey: z.string().optional(),
  difficulty,
  timing: z.enum(['timed', 'relaxed']),
  durationMs: z.number().nullable(),
  questionIds: z.array(z.string()),
  startedAt: z.number(),
}

export const snapshotSchema: z.ZodType<RoundSnapshot> = z.object({
  ...base,
  endsAt: z.number().nullable(),
  // Added with the rest after an answer (ADR-0010 §3a); snapshots saved before it have no rest.
  pausedAt: z.number().nullable().default(null),
  pausedMs: z.number().default(0),
  slots: z.array(slot),
  current: z.number(),
  draft: z.string(),
  // Added with the helps (ADR-0020); snapshots saved before them used none.
  help: z
    .object({
      kind: z.enum(['retry', 'time', 'clue']),
      position: z.number(),
      clue: z.string().optional(),
    })
    .nullable()
    .default(null),
  // Added with the reveal (ADR-0055).
  reveal: z
    .object({
      position: z.number(),
      answer: z.object({ rank: z.number(), canonical: z.string() }).optional(),
    })
    .nullable()
    .default(null),
})

export const resultSchema: z.ZodType<RoundResult> = z.object({
  ...base,
  records: z.array(record),
  finishedAt: z.number(),
  pausedMs: z.number().optional(),
  endReason: z.enum(['completed', 'expired', 'ended', 'busted']),
  score: z.number(),
  maxScore: z.number(),
})

export const activeSchema = snapshotSchema.nullable()
export const historySchema = z.array(resultSchema)
export const seenSchema = z.array(z.string())

export const dailySchema = z.record(
  z.string(),
  z.object({
    easy: resultSchema.optional(),
    medium: resultSchema.optional(),
    hard: resultSchema.optional(),
  }),
)

export const settingsSchema = z.object({
  hasSeenHowTo: z.boolean().default(false),
  lastUnlimited: z
    .object({ categories: z.array(z.string()), difficulty, relaxed: z.boolean() })
    .nullable()
    .default(null),
  /** ADR-0028: the London hour this browser asked to be reminded at; null when off. Additive, so no new version. */
  reminderHour: z.number().int().min(0).max(23).nullable().default(null),
  /** Sound and vibration: off until the player turns it on. Additive, so no new version. */
  cues: z.boolean().default(false),
})

/** ADR-0009 §6: the one-time import of this device's history to the server, done or declined. */
export const importedSchema = z
  .object({ at: z.number(), count: z.number(), declined: z.boolean().default(false) })
  .nullable()

/** ADR-0013 §1: when the player last put off installing the app. */
export const installDismissedSchema = z.number().nullable()

/** ADR-0028 §11: when the player last said "Not now" to a reminder offer. */
export const reminderDismissedSchema = z.number().nullable()

/** ADR-0036: the last "beat my score" link opened with something left to play. */
export const challengeSchema = z
  .object({
    dateKey: z.string(),
    scores: z.object({
      easy: z.number().optional(),
      medium: z.number().optional(),
      hard: z.number().optional(),
    }),
  })
  .nullable()

/** The last day the streak flame was lit in front of the player. */
export const flameLitSchema = z.string().nullable()

/** The place last seen on the league board. */
export const leaguePlaceSchema = z
  .object({ week: z.string(), tier: z.string(), username: z.string(), rank: z.number().int() })
  .nullable()

/** The code of a private league invite opened before signing in. */
export const leagueInviteSchema = z.string().nullable()
