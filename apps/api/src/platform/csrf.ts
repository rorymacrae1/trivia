import type { FastifyInstance, FastifyRequest } from 'fastify'
import { ProblemError } from './problem'

declare module 'fastify' {
  interface FastifyContextConfig {
    /** `false` exempts a route from the CSRF checks. Test-only routes alone may use it. */
    csrf?: false
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function isJson(contentType: string | undefined): boolean {
  return contentType?.split(';', 1)[0]?.trim().toLowerCase() === 'application/json'
}

function hasBody(request: FastifyRequest): boolean {
  const length = request.headers['content-length']
  return (
    request.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0')
  )
}

/**
 * ADR-0009 §3, checks 2 and 3, on every unsafe method:
 * - JSON only: a cross-origin JSON request needs a CORS preflight, which the API never grants.
 * - Same origin: `Sec-Fetch-Site: same-origin` when sent, else `Origin` equal to PUBLIC_ORIGIN; neither → 403.
 */
export function registerCsrfGuard(app: FastifyInstance, publicOrigin: string | undefined): void {
  const expectedOrigin = publicOrigin ? new URL(publicOrigin).origin : undefined

  // Only JSON bodies are parsed; an empty JSON body (a bodiless DELETE with the header set) is no body.
  const parseJson = app.getDefaultJsonParser('error', 'error')
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body === '') {
      done(null, undefined)
      return
    }
    parseJson(request, body.toString(), done)
  })

  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method) || request.routeOptions.config.csrf === false) return

    const contentType = request.headers['content-type']
    if (
      (request.method === 'POST' || hasBody(request) || contentType !== undefined) &&
      !isJson(contentType)
    ) {
      throw new ProblemError(
        415,
        'unsupported_media_type',
        'Unsupported media type',
        'Send application/json.',
      )
    }

    const site = request.headers['sec-fetch-site']
    const sameOrigin =
      site !== undefined
        ? site === 'same-origin'
        : expectedOrigin !== undefined && request.headers.origin === expectedOrigin
    if (!sameOrigin) {
      throw new ProblemError(403, 'cross_site_request', 'Cross-site request refused')
    }
  })
}
