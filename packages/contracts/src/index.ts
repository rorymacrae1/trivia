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

// `not_configured` only outside production (DATABASE_URL is optional in dev/test). 503 when not ready.
export const ReadyResponse = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.object({
    database: z.object({
      status: z.enum(['ok', 'down', 'permission_denied', 'not_configured']),
      migrations: z.object({ applied: z.number().int(), expected: z.number().int() }).optional(),
    }),
  }),
})
export type ReadyResponse = z.infer<typeof ReadyResponse>

/** Test-only server clock control (ADR-0008 §6). Never registered when NODE_ENV=production. */
export const TestClockRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('set'), now: z.iso.datetime({ offset: true }) }),
  z.object({ action: z.literal('advance'), ms: z.number().int().min(0) }),
  z.object({ action: z.literal('reset') }),
])
export type TestClockRequest = z.infer<typeof TestClockRequest>

export const TestClockResponse = z.object({
  now: z.iso.datetime(),
  frozen: z.boolean(),
})
export type TestClockResponse = z.infer<typeof TestClockResponse>
