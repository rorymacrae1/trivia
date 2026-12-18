import { and, eq, gte, sql } from 'drizzle-orm'
import type { Db } from '../../platform/db'
import { round, roundAction, roundAnswer } from './tables'

/**
 * ADR-0008 §9 `round_finished`. No player id (the analytics forwarder adds an HMAC id in M8), no answer text,
 * no username: only counts, enums and timings.
 */
export interface RoundFinishedEvent {
  event: 'round_finished'
  mode: string
  difficulty: string
  timing: string
  status: string
  endReason: string | null
  score: number | null
  answered: number
  skipped: number
  /** Null for Relaxed rounds. */
  timeUsedMs: number | null
  /** True when an answer was accepted in the SUBMIT_GRACE_MS window (ADR-0010 §3). */
  graceUsed: boolean
}

/** Null when the round is gone (deleted with its player) or still playing: the job then has nothing to send. */
export async function describeFinishedRound(
  db: Db,
  roundId: string,
): Promise<RoundFinishedEvent | null> {
  const [r] = await db.select().from(round).where(eq(round.id, roundId)).limit(1)
  if (!r || r.status === 'playing' || r.finishedAt === null) return null
  const [counts] = await db
    .select({
      answered: sql<number>`count(*) filter (where ${roundAnswer.status} = 'answered')::int`,
      skipped: sql<number>`count(*) filter (where ${roundAnswer.status} = 'skipped')::int`,
    })
    .from(roundAnswer)
    .where(eq(roundAnswer.roundId, roundId))
  const [grace] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(roundAction)
    // received_at bound: only the partitions since the round started (ADR-0010 §3).
    .where(
      and(
        eq(roundAction.roundId, roundId),
        gte(roundAction.receivedAt, r.startedAt),
        eq(roundAction.outcome, 'grace'),
      ),
    )
  const end = r.endsAt === null ? null : Math.min(r.finishedAt.getTime(), r.endsAt.getTime())
  return {
    event: 'round_finished',
    mode: r.mode,
    difficulty: r.difficulty,
    timing: r.timing,
    status: r.status,
    endReason: r.endReason,
    score: r.score,
    answered: counts?.answered ?? 0,
    skipped: counts?.skipped ?? 0,
    // Play time: rests after answers are not time used (ADR-0010 §3a).
    timeUsedMs: end === null ? null : Math.max(0, end - r.startedAt.getTime() - r.pausedMs),
    graceUsed: (grace?.n ?? 0) > 0,
  }
}
