import { and, asc, eq } from 'drizzle-orm'
import type { FinishedPlay } from '@t10/domain'
import type { Db } from '../../platform/db'
import { question } from '../content'
import { round, roundAnswer, roundQuestion } from './tables'

/**
 * A player's finished live rounds for the achievement rules (ADR-0045). Imported rounds are left out: their answers
 * and times came from the browser. No typed text leaves this function.
 */
export async function finishedPlays(db: Db, playerId: string): Promise<FinishedPlay[]> {
  const rows = await db
    .select({
      id: round.id,
      mode: round.mode,
      timing: round.timing,
      difficulty: round.difficulty,
      dateKey: round.dailyDate,
      finishedAt: round.finishedAt,
      score: round.score,
      questionId: roundQuestion.questionId,
      categoryId: question.categoryId,
      resultKind: roundAnswer.resultKind,
      matchedRank: roundAnswer.matchedRank,
      lost: roundAnswer.lost,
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
    .innerJoin(question, eq(question.id, roundQuestion.questionId))
    .where(
      and(eq(round.playerId, playerId), eq(round.status, 'finished'), eq(round.source, 'live')),
    )
    .orderBy(asc(round.finishedAt), asc(round.id), asc(roundQuestion.position))

  const plays = new Map<string, FinishedPlay & { answers: FinishedPlay['answers'][number][] }>()
  for (const r of rows) {
    let play = plays.get(r.id)
    if (!play) {
      if (r.finishedAt === null || r.score === null)
        throw new Error(`round ${r.id}: finished without a score or finish time`)
      // Enum casts are guaranteed by the table CHECK constraints.
      play = {
        mode: r.mode as FinishedPlay['mode'],
        timing: r.timing as FinishedPlay['timing'],
        difficulty: r.difficulty as FinishedPlay['difficulty'],
        dateKey: r.dateKey,
        finishedAt: r.finishedAt.getTime(),
        score: r.score,
        answers: [],
      }
      plays.set(r.id, play)
    }
    play.answers.push({
      questionId: r.questionId,
      categoryId: r.categoryId,
      rank:
        r.resultKind === 'ranked' && r.matchedRank !== null && r.matchedRank <= 10
          ? r.matchedRank
          : null,
      lost: r.lost,
    })
  }
  return [...plays.values()]
}
