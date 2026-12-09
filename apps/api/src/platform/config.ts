import { z } from 'zod'

const ConfigSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5318),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    TRUST_PROXY: z.stringbool().default(false),
    PUBLIC_ORIGIN: z.url().optional(),
    ENABLE_TEST_CLOCK: z.stringbool().default(false),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, 'must be a postgres:// or postgresql:// URL')
      .optional(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.ENABLE_TEST_CLOCK), {
    path: ['ENABLE_TEST_CLOCK'],
    message: 'ENABLE_TEST_CLOCK is refused when NODE_ENV=production',
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.DATABASE_URL !== undefined, {
    path: ['DATABASE_URL'],
    message: 'DATABASE_URL is required when NODE_ENV=production',
  })

export type Config = z.infer<typeof ConfigSchema>

export class ConfigError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`)
    this.name = 'ConfigError'
  }
}

/** Parses env once at boot. Throws ConfigError listing every invalid key; values are never echoed. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = ConfigSchema.safeParse(env)
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`))
  }
  return result.data
}
