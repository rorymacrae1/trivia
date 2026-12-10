import { z } from 'zod'

/** RFC 9457 problem details. `type` is a stable slug such as `round_expired`. */
export const Problem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  detail: z.string().optional(),
  instance: z.string().optional(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
}).meta({ id: 'Problem' })
export type Problem = z.infer<typeof Problem>

export const HealthResponse = z.object({ status: z.literal('ok') })
export type HealthResponse = z.infer<typeof HealthResponse>

// Public readiness is status only; dependency details are logged, never returned. 503 when not ready.
export const ReadyResponse = z.object({
  status: z.enum(['ready', 'not_ready']),
})
export type ReadyResponse = z.infer<typeof ReadyResponse>

export const PlayerProfile = z.object({
  username: z.string(),
  playerCode: z.string(),
  avatarId: z.string(),
})
export type PlayerProfile = z.infer<typeof PlayerProfile>

/** GET /api/v1/me (ADR-0009 §1). `streak` is null until streaks ship (M5e) and for players who never finished a Daily. */
export const MeResponse = z.object({
  playerId: z.uuid(),
  kind: z.enum(['guest', 'registered']),
  profile: PlayerProfile,
  streak: z.object({ current: z.number().int().min(0), longest: z.number().int().min(0) }).nullable(),
})
export type MeResponse = z.infer<typeof MeResponse>

/** ASCII letters, digits and underscore only, so look-alike characters can't impersonate another player. */
export const Username = z
  .string()
  .min(3)
  .max(20)
  .regex(/^[A-Za-z0-9_]+$/, 'letters, digits and underscore only')
export type Username = z.infer<typeof Username>

/** The avatar catalogue. Additive changes only; the Product Designer owns the list. */
export const AvatarId = z.enum(['default'])
export type AvatarId = z.infer<typeof AvatarId>

/** PATCH /api/v1/me/profile (ADR-0009 §1). At least one field. Responds with MeResponse. */
export const ProfileUpdateRequest = z
  .strictObject({ username: Username.optional(), avatarId: AvatarId.optional() })
  .refine((b) => b.username !== undefined || b.avatarId !== undefined, { message: 'nothing to update' })
export type ProfileUpdateRequest = z.infer<typeof ProfileUpdateRequest>

/**
 * GET /api/v1/me/export (ADR-0009 §7): every row the player owns, keyed by table name, with SQL column names.
 * Credential material (session token hashes) is left out.
 */
export const PlayerExport = z.object({
  format: z.literal('t10-export-v1'),
  exportedAt: z.iso.datetime(),
  playerId: z.uuid(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
})
export type PlayerExport = z.infer<typeof PlayerExport>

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
