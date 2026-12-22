import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { Problem } from '@t10/contracts'
import { silentReporter, type Reporter } from './reporter'
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod'

export const PROBLEM_CONTENT_TYPE = 'application/problem+json; charset=utf-8'

const PROBLEM_DESCRIPTIONS: Record<string, string> = {
  400: 'Request validation failed (`validation_failed`)',
  401: 'No session (`no_session`)',
  403: 'Refused: `cross_site_request` (ADR-0009 §3), `bot_check_required` or `direct_access` (ADR-0024)',
  404: 'Not found',
  409: 'Conflict, for example `username_taken`',
  415: 'Body is not application/json (`unsupported_media_type`, ADR-0009 §3)',
  422: 'Request refused by a rule, for example `username_not_allowed`',
  429: 'Rate limited (`rate_limited`); see Retry-After (ADR-0009 §4)',
}

/** Response entries for problem statuses; `problemJsonResponses` documents them as application/problem+json. */
export function problemResponses<S extends number>(
  statuses: readonly S[],
): Record<S, typeof Problem> {
  return Object.fromEntries(statuses.map((s) => [s, Problem])) as Record<S, typeof Problem>
}

/** Checks applied to every unsafe /api route: CSRF (403, 415) and the rate limit (429). */
export const UNSAFE_PROBLEMS = [403, 415, 429] as const

interface OpenApiResponse {
  description?: string
  content?: Record<string, unknown>
  headers?: Record<string, unknown>
}

/** Swagger transformObject: 4xx bodies are application/problem+json (RFC 9457), and 429 documents Retry-After. */
export function problemJsonResponses<T extends { paths?: unknown }>(doc: T): T {
  const paths = (doc.paths ?? {}) as Record<
    string,
    Record<string, { responses?: Record<string, OpenApiResponse> }>
  >
  for (const operation of Object.values(paths).flatMap((p) => Object.values(p))) {
    for (const [status, response] of Object.entries(operation.responses ?? {})) {
      const code = Number(status)
      if (code < 400 || code > 499 || !response.content?.['application/json']) continue
      response.description = PROBLEM_DESCRIPTIONS[status] ?? response.description
      response.content = { 'application/problem+json': response.content['application/json'] }
      if (status === '429') {
        response.headers = {
          'Retry-After': {
            description: 'Seconds until a retry may succeed',
            schema: { type: 'integer' },
          },
        }
      }
    }
  }
  return doc
}

/** Throw from a route or service to return an RFC 9457 problem with a stable `type` slug. */
export class ProblemError extends Error {
  constructor(
    readonly status: number,
    readonly type: string,
    readonly title: string,
    readonly detail?: string,
    readonly headers: Record<string, string> = {},
    /** RFC 9457 extension members declared on the Problem contract. */
    readonly extensions: Pick<Problem, 'roundId' | 'round' | 'siteKey'> = {},
  ) {
    super(detail ?? title)
    this.name = 'ProblemError'
  }
}

const SLUG_BY_STATUS: Record<number, [type: string, title: string]> = {
  400: ['bad_request', 'Bad request'],
  401: ['unauthorized', 'Unauthorized'],
  403: ['forbidden', 'Forbidden'],
  404: ['not_found', 'Not found'],
  405: ['method_not_allowed', 'Method not allowed'],
  406: ['not_acceptable', 'Not acceptable'],
  409: ['conflict', 'Conflict'],
  413: ['payload_too_large', 'Payload too large'],
  415: ['unsupported_media_type', 'Unsupported media type'],
  429: ['rate_limited', 'Too many requests'],
}

function send(
  reply: FastifyReply,
  request: FastifyRequest,
  problem: Omit<Problem, 'instance'>,
): FastifyReply {
  const body: Problem = { ...problem, instance: request.url.split('?', 1)[0] ?? request.url }
  // Serialised here so route response schemas never apply to error bodies.
  return reply.code(problem.status).type(PROBLEM_CONTENT_TYPE).send(JSON.stringify(body))
}

function toProblem(error: FastifyError | ProblemError): Omit<Problem, 'instance'> {
  if (error instanceof ProblemError) {
    return {
      type: error.type,
      title: error.title,
      status: error.status,
      ...(error.detail ? { detail: error.detail } : {}),
      ...error.extensions,
    }
  }
  if (hasZodFastifySchemaValidationErrors(error)) {
    return {
      type: 'validation_failed',
      title: 'Request validation failed',
      status: 400,
      errors: error.validation.map((v) => ({
        path: `${error.validationContext ?? 'request'}${v.instancePath}`,
        message: v.message ?? 'Invalid value',
      })),
    }
  }
  const status = error.statusCode ?? 500
  if (!isResponseSerializationError(error) && status >= 400 && status < 500) {
    const [type, title] = SLUG_BY_STATUS[status] ?? ['client_error', 'Client error']
    return { type, title, status, detail: error.message }
  }
  return { type: 'internal_error', title: 'Internal server error', status: 500 }
}

export function registerProblemHandlers(
  app: FastifyInstance,
  reporter: Reporter = silentReporter,
): void {
  app.setErrorHandler<FastifyError | ProblemError>((error, request, reply) => {
    const problem = toProblem(error)
    if (error instanceof ProblemError) reply.headers(error.headers)
    if (problem.status >= 500) {
      request.log.error({ err: error }, 'request failed')
      // The route pattern, not the address: the address carries round ids. `requestId` finds the log line.
      reporter.error(error, {
        route: `${request.method} ${request.routeOptions.url ?? 'unknown'}`,
        requestId: request.id,
      })
    } else request.log.info({ problemType: problem.type }, 'request rejected')
    return send(reply, request, problem)
  })

  app.setNotFoundHandler((request, reply) =>
    send(reply, request, { type: 'not_found', title: 'Not found', status: 404 }),
  )
}
