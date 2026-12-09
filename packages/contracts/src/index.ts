import { z } from 'zod'

/** RFC 9457 problem details. `type` is a stable slug such as `round_expired`. */
export const Problem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  detail: z.string().optional(),
  instance: z.string().optional(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
})
export type Problem = z.infer<typeof Problem>

export const HealthResponse = z.object({ status: z.literal('ok') })
export type HealthResponse = z.infer<typeof HealthResponse>

export const ReadyResponse = z.object({
  status: z.literal('ready'),
  migrations: z.object({ applied: z.number().int(), expected: z.number().int() }),
})
export type ReadyResponse = z.infer<typeof ReadyResponse>
