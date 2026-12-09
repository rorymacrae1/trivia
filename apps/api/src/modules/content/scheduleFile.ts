import { z } from 'zod'
import { DAILY_TIME_ZONE, isDateKey } from '@t10/domain'

const ref = z.object({ id: z.string().min(1), contentVersion: z.number().int().min(1) })
const round = z.array(ref).length(6)

export const scheduleFileSchema = z.object({
  schemaVersion: z.literal(1),
  timeZone: z.literal(DAILY_TIME_ZONE),
  salt: z.string(),
  entries: z.record(
    z.string().refine(isDateKey, 'must be a YYYY-MM-DD date key'),
    z.object({
      generatedAt: z.string(),
      prototype: z.boolean(),
      easy: round,
      medium: round,
      hard: round,
    }),
  ),
})

export type ScheduleFile = z.infer<typeof scheduleFileSchema>
