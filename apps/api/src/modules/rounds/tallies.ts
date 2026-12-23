import { and, eq, sql } from 'drizzle-orm'
import type { Difficulty } from '@t10/domain'
import type { Db } from '../../platform/db'
import { round, roundAnswer, roundQuestion } from './tables'

/** How many finished live rounds of a Daily scored each Top 10 rank of one question (ADR-0026). */
export interface AnswerTally {
  questionId: string
  contentVersion: number
  /** Finished rounds that had this question. */
  players: number
  /** Top 10 rank → rounds whose answer scored it. Ranks nobody found are absent. */
  hits: Map<number, number>
}

/**
 * Counts per question and rank across everyone who finished a London Daily at one difficulty. Counts only: no
 * player, typed text or round id leaves this function. Imported rounds (history import) are left out, so only
 * play on the day counts.
 */
export async function answerTallies(
  db: Db,
  date: string,
  difficulty: Difficulty,
): Promise<AnswerTally[]> {
  const rank = sql<
    number | null
  >`case when ${roundAnswer.resultKind} = 'ranked' then ${roundAnswer.matchedRank} end`
  const rows = await db
    .select({
      questionId: roundQuestion.questionId,
      contentVersion: roundQuestion.contentVersion,
      rank,
      n: sql<number>`count(*)::int`,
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
        eq(round.mode, 'daily'),
        eq(round.dailyDate, date),
        eq(round.difficulty, difficulty),
        eq(round.status, 'finished'),
        eq(round.source, 'live'),
      ),
    )
    .groupBy(roundQuestion.questionId, roundQuestion.contentVersion, rank)

  const byQuestion = new Map<string, AnswerTally>()
  for (const r of rows) {
    const key = `${r.questionId}@${r.contentVersion}`
    const t = byQuestion.get(key) ?? {
      questionId: r.questionId,
      contentVersion: r.contentVersion,
      players: 0,
      hits: new Map<number, number>(),
    }
    t.players += r.n
    if (r.rank !== null) t.hits.set(r.rank, (t.hits.get(r.rank) ?? 0) + r.n)
    byQuestion.set(key, t)
  }
  return [...byQuestion.values()]
}
