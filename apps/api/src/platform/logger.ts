import type { FastifyServerOptions } from 'fastify'
import type { Config } from './config'

export interface LogStream {
  write(msg: string): void
}

// ADR-0008 §5: never log session credentials or answer text.
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  'headers.cookie',
  'headers.authorization',
  // The site's shared secret (ADR-0024).
  'req.headers["x-origin-secret"]',
  'headers["x-origin-secret"]',
  'headers["set-cookie"]',
  'req.body.text',
  'body.text',
  // Sign-in by email (ADR-0022).
  'req.body.email',
  'body.email',
  'req.body.code',
  'body.code',
  // Problem reports (ADR-0038).
  'req.body.title',
  'body.title',
  'req.body.details',
  'body.details',
]

export function loggerOptions(config: Config, stream?: LogStream): FastifyServerOptions['logger'] {
  return {
    level: config.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    ...(stream ? { stream } : {}),
  }
}
