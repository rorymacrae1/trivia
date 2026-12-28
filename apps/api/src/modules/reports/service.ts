import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { REPORT_DETAILS_MAX, REPORT_TITLE_MAX, type ProblemReportRequest } from '@t10/contracts'
import type { Clock } from '../../platform/clock'
import type { Database, Db } from '../../platform/db'
import { ProblemError } from '../../platform/problem'
import { cleanText } from './clean'
import { problemReport } from './tables'

const DAY_MS = 86_400_000
/** Kept this long, as the privacy page says. */
export const KEEP_DAYS = 180
/** From everyone together, so a flood from many addresses can't bury the real ones or fill the database. */
export const MAX_PER_DAY = 200

export interface Reports {
  save(report: ProblemReportRequest): Promise<void>
}

/** ADR-0038. Never told who is asking: the route passes on the report and nothing else. */
export function createReports(deps: { database: Database | null; clock: Clock }): Reports {
  return {
    async save(report) {
      if (!deps.database)
        throw new ProblemError(503, 'database_unavailable', 'Database is not configured')
      const title = cleanText(report.title.replace(/\s+/g, ' '), REPORT_TITLE_MAX)
      const details = cleanText(report.details, REPORT_DETAILS_MAX)
      if (!title || !details)
        throw new ProblemError(422, 'empty_report', 'Nothing readable in the report')
      const { db } = deps.database
      const now = deps.clock.now()
      const recent = await db.execute<{ n: number }>(
        sql`select count(*)::int as n from ${problemReport} where created_at > ${new Date(now - DAY_MS)}`,
      )
      if ((recent.rows[0]?.n ?? 0) >= MAX_PER_DAY)
        throw new ProblemError(429, 'too_many_reports', 'Too many reports today')
      await db.insert(problemReport).values({
        id: randomUUID(),
        createdAt: new Date(now),
        title,
        details,
        page: report.page,
        device: report.device,
        installed: report.installed,
        version: report.version,
      })
    },
  }
}

export async function deleteOldReports(db: Db, now: number): Promise<{ reportsDeleted: number }> {
  const res = await db.execute(
    sql`delete from ${problemReport} where created_at < ${new Date(now - KEEP_DAYS * DAY_MS)}`,
  )
  return { reportsDeleted: res.rowCount ?? 0 }
}
