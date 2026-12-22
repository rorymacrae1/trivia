import { addDays, dailyKeyFromInstant, DIFFICULTIES } from '@t10/domain'
import { and, countDistinct, gt, lte } from 'drizzle-orm'
import type { Db } from '../../platform/db'
import { dailyChallenge } from './tables'

const LOOK_AHEAD_DAYS = 60

/**
 * Days after today (Europe/London) that have a complete Daily, up to the first gap. Stops counting at 60, which is
 * plenty for an alert at 14.
 */
export async function dailyDaysAhead(db: Db, now: number): Promise<number> {
  const today = dailyKeyFromInstant(now)
  const rows = await db
    .select({ date: dailyChallenge.dailyDate, rounds: countDistinct(dailyChallenge.difficulty) })
    .from(dailyChallenge)
    .where(
      and(
        gt(dailyChallenge.dailyDate, today),
        lte(dailyChallenge.dailyDate, addDays(today, LOOK_AHEAD_DAYS)),
      ),
    )
    .groupBy(dailyChallenge.dailyDate)
  const complete = new Set(rows.filter((r) => r.rounds === DIFFICULTIES.length).map((r) => r.date))
  let days = 0
  while (complete.has(addDays(today, days + 1))) days++
  return days
}
