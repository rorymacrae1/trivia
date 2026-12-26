import { sql } from 'drizzle-orm'
import type { UsageEvent } from '@t10/contracts'
import { dailyKeyFromInstant } from '@t10/domain'
import type { Clock } from '../../platform/clock'
import type { Database } from '../../platform/db'
import { ProblemError } from '../../platform/problem'
import { question } from '../content'
import { usageCount } from './tables'

export interface Usage {
  count(event: UsageEvent): Promise<void>
}

/** ADR-0034. Never told who is asking: the route passes on the event and nothing else. */
export function createUsage(deps: { database: Database | null; clock: Clock }): Usage {
  return {
    async count({ event, detail }) {
      if (!deps.database)
        throw new ProblemError(503, 'database_unavailable', 'Database is not configured')
      const day = dailyKeyFromInstant(deps.clock.now())
      const aboutQuestion = event === 'more_info' || event === 'question_flagged'
      // An unknown question adds no row, so nobody can fill the table with made-up ids.
      await deps.database.db.execute(sql`
        insert into ${usageCount} (day, event, detail, count)
        select ${day}::date, ${event}::text, ${detail}::text, 1
        ${aboutQuestion ? sql`where exists (select 1 from ${question} where ${question.id} = ${detail})` : sql``}
        on conflict (day, event, detail) do update set count = ${usageCount}.count + 1`)
    },
  }
}
