import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseQuestions } from '@t10/domain/question.schema'
import type { Question } from '@t10/domain'
import { categories } from '../src/categories'
import { lintQuestion } from '../src/lint'
import { seedQuestions } from '../src/seedQuestions'
import { reportPathOf, writeJson } from '../pipeline/files'
import { classifySource } from '../pipeline/sources'
import { verifyDraft } from '../pipeline/verify'
import {
  approve,
  edit,
  getDraft,
  listDrafts,
  reject,
  requestChanges,
  ReviewError,
} from '../review/actions'
import { formatBank } from '../review/bankFormat'
import { computeQuota } from '../review/quota'
import { createReviewServer, startReviewServer } from '../review/server'
import type { Workspace } from '../review/workspace'

const SRC = join(import.meta.dirname, '../src')
const NOW = new Date('2026-12-20T10:00:00Z')
const strong = (q: Question) => q.sources.some((s) => classifySource(s.url).tier <= 2)
const proto = seedQuestions.find((q) => q.contentType === 'objective' && strong(q)) as Question

function workspace(): Workspace {
  const dir = mkdtempSync(join(tmpdir(), 't10-review-'))
  mkdirSync(join(dir, 'drafts'))
  copyFileSync(join(SRC, 'questions.seed.json'), join(dir, 'bank.json'))
  copyFileSync(join(SRC, 'daily-schedule.json'), join(dir, 'schedule.json'))
  writeFileSync(join(dir, 'retired.json'), '[]\n')
  writeFileSync(join(dir, 'log.jsonl'), '')
  return {
    draftsDir: join(dir, 'drafts'),
    bankPath: join(dir, 'bank.json'),
    retiredPath: join(dir, 'retired.json'),
    logPath: join(dir, 'log.jsonl'),
    schedulePath: join(dir, 'schedule.json'),
    categories,
    reviewer: 'tester',
    now: () => NOW,
  }
}

const text = (q: Question) => [...q.answers, ...q.extraAnswers].map((a) => a.canonical).join(' ')

/** Puts a draft in the folder as `content:verify` leaves it. */
async function put(
  ws: Workspace,
  id: string,
  over: Record<string, unknown> = {},
  crossCheck?: () => Promise<string[]>,
) {
  const raw = { ...proto, id, provenance: { origin: 'ai', generatedOn: '2026-12-20' }, ...over }
  const { draft, report } = await verifyDraft(raw, {
    today: '2026-12-20',
    now: () => NOW.toISOString(),
    bank: JSON.parse(readFileSync(ws.bankPath, 'utf8')) as Question[],
    otherDrafts: [],
    retiredIds: new Set(),
    fetchPage: async () => ({ status: 200, text: text(proto) }),
    archiveUrl: async (u) => `https://web.archive.org/${u}`,
    ...(crossCheck ? { crossCheck } : {}),
  })
  const file = join(ws.draftsDir, `${id}.json`)
  writeJson(file, draft)
  writeJson(reportPathOf(file), report)
  return file
}

const ALL = {
  clearAndUnambiguous: true,
  answersVerified: true,
  difficultyAppropriate: true,
  interestingReveal: true,
}
const verifiedInBank = seedQuestions.filter(
  (q) => q.verification.approvalStatus === 'verified',
).length
const logLines = (ws: Workspace) =>
  readFileSync(ws.logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))

describe('bank serialisation', () => {
  it('reproduces the committed bank byte for byte, so approving changes only its own lines', () => {
    const raw = readFileSync(join(SRC, 'questions.seed.json'), 'utf8')
    expect(formatBank(JSON.parse(raw))).toBe(raw)
  })
})

describe('quota', () => {
  it('splits the launch gate over every category and difficulty and counts only verified questions', () => {
    const ws = workspace()
    const quota = computeQuota(ws, seedQuestions, { entries: {} })
    expect(quota.cells).toHaveLength(categories.length * 3)
    expect(quota.cells[0]?.target).toBe(Math.ceil(1080 / (categories.length * 3)))
    expect(quota.verified).toBe(verifiedInBank)
    const verified = {
      ...proto,
      verification: { ...proto.verification, approvalStatus: 'verified' as const },
    }
    const cell = computeQuota(ws, [verified], { entries: {} }).cells.find(
      (c) => c.categoryId === proto.categoryId && c.difficulty === proto.difficulty,
    )
    expect(cell?.verified).toBe(1)
    expect(cell?.gap).toBe((cell?.target ?? 0) - 1)
  })

  it('counts schedule days from today until the first prototype or missing day', () => {
    const entries = {
      '2026-12-20': {},
      '2026-12-21': {},
      '2026-12-22': { prototype: true },
      '2026-12-23': {},
    }
    expect(computeQuota(workspace(), [], { entries }).scheduleHorizonDays).toBe(2)
    expect(computeQuota(workspace(), [], { entries: {} }).scheduleHorizonDays).toBe(0)
  })
})

describe('approve', () => {
  it('moves a reviewed draft into the bank, appending only its own lines, and logs who and how long', async () => {
    const ws = workspace()
    const before = readFileSync(ws.bankPath, 'utf8')
    const file = await put(ws, 'review-ok')
    const out = approve(ws, 'review-ok', {
      checklist: ALL,
      note: 'checked against the source',
      reviewSeconds: 321,
    })
    expect(out.verified).toBe(verifiedInBank + 1)
    const after = readFileSync(ws.bankPath, 'utf8')
    const parsed = parseQuestions(JSON.parse(after))
    expect(parsed.errors).toEqual([])
    const added = parsed.questions.find((q) => q.id === 'review-ok') as Question
    expect(added.verification).toMatchObject({
      approvalStatus: 'verified',
      lastVerifiedOn: '2026-12-20',
      verifiedBy: 'tester',
    })
    expect(added.checklist).toMatchObject({ ...ALL, reviewerNote: 'checked against the source' })
    expect(lintQuestion(added)).toEqual([])
    // Everything before the new entry is untouched.
    expect(after.startsWith(before.slice(0, before.lastIndexOf(']')).trimEnd())).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(existsSync(reportPathOf(file))).toBe(false)
    expect(logLines(ws)).toEqual([
      expect.objectContaining({
        action: 'approve',
        actor: 'tester',
        id: 'review-ok',
        toStatus: 'verified',
        reviewSeconds: 321,
      }),
    ])
  })

  it.each([
    ['no checklist items', {}],
    ['three of four items', { ...ALL, interestingReveal: false }],
  ])('refuses with %s ticked', async (_name, checklist) => {
    const ws = workspace()
    await put(ws, 'review-ticks')
    expect(() => approve(ws, 'review-ticks', { checklist })).toThrow(/tick every checklist item/)
    expect(listDrafts(ws).map((d) => d.id)).toContain('review-ticks')
  })

  it('refuses a draft that has not passed content:verify', async () => {
    const ws = workspace()
    await put(ws, 'review-bad', { prompt: 'x'.repeat(120) })
    expect(() => approve(ws, 'review-bad', { checklist: ALL })).toThrow(/needs-review/)
  })

  it('refuses a stale report', async () => {
    const ws = workspace()
    const file = await put(ws, 'review-stale')
    const report = JSON.parse(readFileSync(reportPathOf(file), 'utf8'))
    writeJson(reportPathOf(file), { ...report, contentVersion: 9 })
    expect(() => approve(ws, 'review-stale', { checklist: ALL })).toThrow(/different version/)
  })

  it('needs a note when the independent cross-check disagreed', async () => {
    const ws = workspace()
    await put(ws, 'review-v9', {}, async () => ['Nowhere'])
    expect(() => approve(ws, 'review-v9', { checklist: ALL })).toThrow(/cross-check disagreed/)
    expect(
      approve(ws, 'review-v9', { checklist: ALL, note: 'sources agree with the draft' }).id,
    ).toBe('review-v9')
  })

  it('replaces a published question only with the next version', async () => {
    const ws = workspace()
    await put(ws, proto.id, { contentVersion: 5 })
    // V2 already refuses a wrong version during verify, so the draft never becomes reviewable.
    expect(() => approve(ws, proto.id, { checklist: ALL })).toThrow(/needs-review/)
    await put(ws, proto.id, { contentVersion: proto.contentVersion + 1 })
    expect(getDraft(ws, proto.id).isEditOfPublished).toBe(true)
    approve(ws, proto.id, { checklist: ALL })
    const bank = JSON.parse(readFileSync(ws.bankPath, 'utf8')) as Question[]
    expect(bank.filter((q) => q.id === proto.id)).toHaveLength(1)
    expect(bank.find((q) => q.id === proto.id)?.contentVersion).toBe(proto.contentVersion + 1)
  })
})

describe('request changes, reject and edit', () => {
  it('request-changes needs a note, returns the draft to draft and keeps the file', async () => {
    const ws = workspace()
    const file = await put(ws, 'review-rc')
    expect(() => requestChanges(ws, 'review-rc', { note: ' ' })).toThrow(/what needs changing/)
    requestChanges(ws, 'review-rc', { note: 'rank 4 and 5 look swapped' })
    const d = getDraft(ws, 'review-rc')
    expect(d.draft.verification.approvalStatus).toBe('draft')
    expect(d.draft.checklist.reviewerNote).toBe('rank 4 and 5 look swapped')
    expect(existsSync(file)).toBe(true)
    expect(listDrafts(ws).find((x) => x.id === 'review-rc')?.reviewable).toBe(false)
  })

  it('reject needs a reason and retires the id for ever', async () => {
    const ws = workspace()
    const file = await put(ws, 'review-rej')
    expect(() => reject(ws, 'review-rej', {})).toThrow(/reason/)
    expect(reject(ws, 'review-rej', { reason: 'ranks by date' })).toEqual({ retired: true })
    expect(JSON.parse(readFileSync(ws.retiredPath, 'utf8'))).toEqual([
      { id: 'review-rej', retiredOn: '2026-12-20', reason: 'ranks by date' },
    ])
    expect(existsSync(file)).toBe(false)
    expect(logLines(ws).at(-1)).toMatchObject({ action: 'reject', toStatus: 'retired' })
  })

  it('rejecting an edit of a published question discards the edit without retiring the id', async () => {
    const ws = workspace()
    await put(ws, proto.id, { contentVersion: proto.contentVersion + 1 })
    expect(reject(ws, proto.id, { reason: 'edit not needed' })).toEqual({ retired: false })
    expect(readFileSync(ws.retiredPath, 'utf8').trim()).toBe('[]')
  })

  it('edit validates the JSON, cannot change the id, resets to draft and drops the stale report', async () => {
    const ws = workspace()
    const file = await put(ws, 'review-edit')
    const current = JSON.parse(readFileSync(file, 'utf8'))
    expect(() => edit(ws, 'review-edit', '{nope')).toThrow(/valid JSON/)
    expect(() => edit(ws, 'review-edit', JSON.stringify({ ...current, id: 'other' }))).toThrow(
      /id cannot be changed/,
    )
    expect(() => edit(ws, 'review-edit', JSON.stringify({ ...current, answers: [] }))).toThrow(
      /not schema-valid/,
    )
    edit(
      ws,
      'review-edit',
      JSON.stringify({ ...current, prompt: 'A reworded prompt about the same ranking?' }),
    )
    expect(getDraft(ws, 'review-edit').draft.verification.approvalStatus).toBe('draft')
    expect(existsSync(reportPathOf(file))).toBe(false)
    expect(() => approve(ws, 'review-edit', { checklist: ALL })).toThrow(/needs-review/)
  })

  it.each(['../etc/passwd', 'A B', 'nope-not-here'])('refuses the id %j', async (id) => {
    expect(() => getDraft(workspace(), id)).toThrow(ReviewError)
  })
})

describe('HTTP server', () => {
  const open: Server[] = []
  afterEach(() => {
    for (const s of open.splice(0)) s.close()
  })
  async function start(ws = workspace()) {
    const server = await startReviewServer(ws, 0)
    open.push(server)
    return { ws, port: (server.address() as { port: number }).port, server }
  }
  const call = (
    port: number,
    path: string,
    o: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ) =>
    new Promise<{
      status: number
      headers: Record<string, string | string[] | undefined>
      body: string
    }>((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: o.headers },
        (res) => {
          let body = ''
          res.on('data', (c: Buffer) => (body += c))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
        },
      )
      req.on('error', reject)
      req.end(o.body)
    })
  const post = (port: number, path: string, body: object, headers: Record<string, string> = {}) =>
    call(port, path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        origin: `http://127.0.0.1:${port}`,
        ...headers,
      },
    })

  it('listens on loopback only', async () => {
    const { server } = await start()
    expect((server.address() as { address: string }).address).toBe('127.0.0.1')
  })

  it('refuses to start when NODE_ENV=production', async () => {
    const before = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      await expect(startReviewServer(workspace(), 0)).rejects.toThrow(/refuses to start/)
    } finally {
      process.env.NODE_ENV = before
    }
  })

  it('serves the page with a strict CSP, and refuses a foreign Host header (DNS rebinding)', async () => {
    const { port } = await start()
    const page = await call(port, '/')
    expect(page.status).toBe(200)
    expect(page.headers['content-security-policy']).toContain("default-src 'self'")
    expect(page.body).toContain('Content review')
    expect((await call(port, '/api/queue', { headers: { host: 'evil.example' } })).status).toBe(403)
  })

  it.each([
    ['no Origin', {}],
    ['a foreign Origin', { origin: 'http://evil.example' }],
  ])('refuses a POST with %s', async (_name, headers: Record<string, string>) => {
    const { port, ws } = await start()
    await put(ws, 'http-csrf')
    const res = await call(port, '/api/draft/http-csrf/approve', {
      method: 'POST',
      body: JSON.stringify({ checklist: ALL }),
      headers: { 'content-type': 'application/json', ...headers },
    })
    expect(res.status).toBe(403)
    expect(existsSync(join(ws.draftsDir, 'http-csrf.json'))).toBe(true)
  })

  it('refuses a cross-site fetch and a non-JSON body', async () => {
    const { port, ws } = await start()
    await put(ws, 'http-ct')
    expect(
      (
        await post(
          port,
          '/api/draft/http-ct/approve',
          { checklist: ALL },
          { 'sec-fetch-site': 'cross-site' },
        )
      ).status,
    ).toBe(403)
    const text = await call(port, '/api/draft/http-ct/approve', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'text/plain', origin: `http://127.0.0.1:${port}` },
    })
    expect(text.status).toBe(415)
  })

  it('lists the queue by largest quota gap, reviewable first, then approves over HTTP', async () => {
    const { port, ws } = await start()
    await put(ws, 'http-a')
    await put(ws, 'http-b', { prompt: 'x'.repeat(120) })
    const queue = JSON.parse((await call(port, '/api/queue')).body) as {
      drafts: { id: string; reviewable: boolean }[]
      reviewer: string
    }
    expect(queue.reviewer).toBe('tester')
    expect(queue.drafts.map((d) => [d.id, d.reviewable])).toEqual([
      ['http-a', true],
      ['http-b', false],
    ])

    const refused = await post(port, '/api/draft/http-a/approve', {
      checklist: { ...ALL, answersVerified: false },
    })
    expect(refused.status).toBe(400)
    expect(JSON.parse(refused.body).error).toMatch(/tick every/)
    const ok = await post(port, '/api/draft/http-a/approve', { checklist: ALL, reviewSeconds: 90 })
    expect(ok.status).toBe(200)
    expect(
      JSON.parse(readFileSync(ws.bankPath, 'utf8')).some((q: Question) => q.id === 'http-a'),
    ).toBe(true)
    expect((await call(port, '/api/draft/http-a')).status).toBe(404)
  })

  it('exposes the quota and refuses unknown routes and methods', async () => {
    const { port } = await start()
    expect(JSON.parse((await call(port, '/api/quota')).body).gates).toEqual({
      beta: 540,
      launch: 1080,
    })
    expect((await call(port, '/nope')).status).toBe(404)
    expect((await call(port, '/api/queue', { method: 'DELETE' })).status).toBe(405)
  })

  it('createReviewServer alone does not bind a port', () => {
    expect(createReviewServer(workspace()).listening).toBe(false)
  })
})
