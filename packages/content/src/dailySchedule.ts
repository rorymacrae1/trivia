import type { DailySchedule } from '@t10/domain'
import raw from './daily-schedule.json'

/** Committed, append-only (ADR-0007). Dates beyond it fall back to seeded selection. */
export const dailySchedule: DailySchedule = raw.entries
