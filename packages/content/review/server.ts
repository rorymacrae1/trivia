/**
 * `npm run content:review` (ADR-0014 §4, M6b): the local review app on 127.0.0.1:5320. Never deployed.
 * Refuses NODE_ENV=production, binds loopback only, and reads and writes only under packages/content (every write is
 * schema-validated in actions.ts).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { approve, edit, getDraft, listDrafts, reject, requestChanges, ReviewError } from './actions'
import { computeQuota, readBank } from './quota'
import { defaultWorkspace, type Workspace } from './workspace'

export const REVIEW_HOST = '127.0.0.1'
export const REVIEW_PORT = 5320
const MAX_BODY = 1_000_000
const PUBLIC_DIR = fileURLToPath(new URL('./public/', import.meta.url))
const ASSETS: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
}

const send = (
  res: ServerResponse,
  status: number,
  body: unknown,
  type = 'application/json; charset=utf-8',
) => {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy':
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'referrer-policy': 'no-referrer',
  })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY) throw new ReviewError('request too large', 413)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    const parsed: unknown = text === '' ? {} : JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    return parsed as Record<string, unknown>
  } catch {
    throw new ReviewError('body must be a JSON object')
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

export function createReviewServer(ws: Workspace = defaultWorkspace()): Server {
  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      if (error instanceof ReviewError) return send(res, error.status, { error: error.message })
      console.error(error)
      send(res, 500, { error: 'internal error' })
    })
  })

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const port = (server.address() as { port: number } | null)?.port
    // DNS rebinding: a hostile page can point its own name at 127.0.0.1, but cannot forge the Host header.
    const allowedHosts = [`${REVIEW_HOST}:${port}`, `localhost:${port}`]
    if (!allowedHosts.includes(req.headers.host ?? ''))
      return send(res, 403, { error: 'wrong host' })

    const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
    const method = req.method ?? 'GET'
    if (method === 'POST') {
      // CSRF: another local page must not be able to approve questions.
      const origin = req.headers.origin
      if (!origin || !allowedHosts.some((h) => origin === `http://${h}`))
        return send(res, 403, { error: 'wrong origin' })
      if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
        return send(res, 403, { error: 'cross-site request' })
      if (!(req.headers['content-type'] ?? '').startsWith('application/json'))
        return send(res, 415, { error: 'send JSON' })
    } else if (method !== 'GET') {
      return send(res, 405, { error: 'method not allowed' })
    }

    if (method === 'GET' && ASSETS[url.pathname]) {
      const [file, type] = ASSETS[url.pathname] as [string, string]
      return send(res, 200, readFileSync(join(PUBLIC_DIR, file), 'utf8'), type)
    }

    if (method === 'GET' && url.pathname === '/api/queue') {
      const quota = computeQuota(
        ws,
        readBank(ws),
        JSON.parse(readFileSync(ws.schedulePath, 'utf8')),
      )
      const gapOf = (d: { categoryId: string | null; difficulty: string | null }) =>
        quota.cells.find((c) => c.categoryId === d.categoryId && c.difficulty === d.difficulty)
          ?.gap ?? 0
      // Largest quota gap first: reviewing there moves the launch gate most.
      const drafts = listDrafts(ws).toSorted(
        (a, b) =>
          Number(b.reviewable) - Number(a.reviewable) ||
          gapOf(b) - gapOf(a) ||
          a.id.localeCompare(b.id),
      )
      return send(res, 200, { drafts, reviewer: ws.reviewer })
    }
    if (method === 'GET' && url.pathname === '/api/quota') {
      return send(
        res,
        200,
        computeQuota(ws, readBank(ws), JSON.parse(readFileSync(ws.schedulePath, 'utf8'))),
      )
    }

    const m = /^\/api\/draft\/([^/]+)(?:\/(approve|request-changes|reject|edit))?$/.exec(
      url.pathname,
    )
    if (m) {
      const id = decodeURIComponent(m[1] as string)
      if (method === 'GET' && !m[2]) return send(res, 200, getDraft(ws, id))
      if (method === 'POST' && m[2]) {
        const body = await readJson(req)
        const reviewSeconds = num(body.reviewSeconds)
        if (m[2] === 'approve') {
          const checklist = (body.checklist ?? {}) as Record<string, boolean>
          return send(res, 200, approve(ws, id, { checklist, note: str(body.note), reviewSeconds }))
        }
        if (m[2] === 'request-changes')
          return (
            requestChanges(ws, id, { note: str(body.note), reviewSeconds }),
            send(res, 200, { ok: true })
          )
        if (m[2] === 'reject')
          return send(res, 200, reject(ws, id, { reason: str(body.reason), reviewSeconds }))
        return (edit(ws, id, str(body.json) ?? ''), send(res, 200, { ok: true }))
      }
    }
    return send(res, 404, { error: 'not found' })
  }
  return server
}

/** Starts the app, or throws when it must not run (production, or a non-loopback bind). */
export function startReviewServer(
  ws: Workspace = defaultWorkspace(),
  port = REVIEW_PORT,
): Promise<Server> {
  if (process.env.NODE_ENV === 'production') {
    return Promise.reject(
      new Error('content:review is a local tool and refuses to start when NODE_ENV=production'),
    )
  }
  const server = createReviewServer(ws)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, REVIEW_HOST, () => resolve(server))
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startReviewServer().then(
    (server) => {
      console.log(
        `Review app on http://${REVIEW_HOST}:${(server.address() as { port: number }).port} (loopback only). Ctrl+C to stop.`,
      )
      for (const signal of ['SIGINT', 'SIGTERM'] as const)
        process.once(signal, () => server.close(() => process.exit(0)))
    },
    (error: Error) => {
      console.error(error.message)
      process.exit(1)
    },
  )
}
