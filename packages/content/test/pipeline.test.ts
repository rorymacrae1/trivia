import { readFileSync, mkdtempSync, readFileSync as read } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Question } from '@t10/domain'
import retired from '../retired-ids.json'
import { seedQuestions } from '../src/seedQuestions'
import { appendLog, isAppendOnly } from '../pipeline/log'
import { classifySource } from '../pipeline/sources'
import {
  forceStatus,
  monthsOld,
  verifyDraft,
  type VerifyContext,
  type VerifyReport,
} from '../pipeline/verify'

const TODAY = '2026-12-20'
const strong = (q: Question) => q.sources.some((s) => classifySource(s.url).tier <= 2)
const base = seedQuestions.find((q) => q.contentType === 'objective' && strong(q)) as Question
const dataDependent = seedQuestions.find(
  (q) => q.contentType === 'data-dependent' && strong(q),
) as Question

/** A fresh draft from the seed, as a model would produce it. */
const draftOf = (q: Question, over: Record<string, unknown> = {}) => ({
  ...q,
  id: 'draft-example',
  provenance: { origin: 'ai', model: 'test', generatedOn: TODAY },
  verification: { approvalStatus: 'draft', lastVerifiedOn: null },
  checklist: {
    clearAndUnambiguous: false,
    answersVerified: false,
    difficultyAppropriate: false,
    interestingReveal: false,
    reviewerNote: '',
  },
  ...over,
})

const allAnswers = (q: Question) =>
  [...q.answers, ...q.extraAnswers].map((a) => a.canonical).join(' ')
const ok200 = (q: Question) => async () => ({
  status: 200,
  text: `<html><p>${allAnswers(q)}</p></html>`,
})

function ctx(over: Partial<VerifyContext> = {}, q: Question = base): VerifyContext {
  return {
    today: TODAY,
    now: () => `${TODAY}T10:00:00.000Z`,
    bank: [],
    otherDrafts: [],
    retiredIds: new Set(),
    fetchPage: ok200(q),
    archiveUrl: async (u) => `https://web.archive.org/web/${u}`,
    ...over,
  }
}

const check = (r: VerifyReport, id: string) => r.checks.find((c) => c.id === id)!
const statusOf = (d: unknown) =>
  (d as { verification: { approvalStatus: string } }).verification.approvalStatus

describe('verifyDraft: a clean draft', () => {
  it('reaches needs-review, never verified, with every blocking check passing', async () => {
    const { draft, report } = await verifyDraft(draftOf(base), ctx())
    expect(report.outcome).toBe('needs-review')
    expect(statusOf(draft)).toBe('needs-review')
    for (const c of report.checks.filter((c) => c.blocking)) expect(c.status, c.id).toBe('pass')
    expect(report.sourceEvidence.every((e) => e.status === 200 && e.sha256 && e.archiveUrl)).toBe(
      true,
    )
    expect(report.coverage).toBe(1)
  })

  it('records the retrieval it made as sourceRetrievedOn', async () => {
    const { draft } = await verifyDraft(draftOf(base), ctx())
    for (const s of (draft as Question).sources) expect(s.sourceRetrievedOn).toBe(TODAY)
  })
})

describe('V1 schema and content lint', () => {
  it.each([
    ['a prompt over the length limit', { prompt: 'x'.repeat(120) }, 'prompt-length'],
    ['a rankHint in the wrong shape', { rankHint: 'Biggest first' }, 'rank-hint'],
    [
      'a chronological metric',
      { ranking: { ...base.ranking, metric: 'Date of release' } },
      'chronology',
    ],
  ])('blocks %s', async (_name, over, rule) => {
    const { report } = await verifyDraft(draftOf(base, over), ctx())
    expect(check(report, 'V1').status).toBe('fail')
    expect(check(report, 'V1').details.join()).toContain(rule)
    expect(report.outcome).toBe('draft')
  })

  it('blocks a schema-invalid draft and skips the checks that need a valid question', async () => {
    const { report, draft } = await verifyDraft(
      { id: 'broken', verification: { approvalStatus: 'verified' } },
      ctx(),
    )
    expect(check(report, 'V1').status).toBe('fail')
    expect(check(report, 'V3').status).toBe('skipped')
    expect(report.outcome).toBe('draft')
    expect(statusOf(draft)).toBe('draft')
  })
})

describe('V2 id', () => {
  const published = { ...base, id: 'draft-example', contentVersion: 1 }
  const rows: [string, Partial<VerifyContext>, number, boolean][] = [
    ['a retired id', { retiredIds: new Set(['draft-example']) }, 1, true],
    ['an id already published at the same version', { bank: [published] }, 1, true],
    ['an id used by another draft', { otherDrafts: [{ ...base, id: 'draft-example' }] }, 1, true],
    ['an edit that bumps a published version by one', { bank: [published] }, 2, false],
  ]
  it.each(rows)('%s', async (_name, over, version, blocks) => {
    const { report } = await verifyDraft(draftOf(base, { contentVersion: version }), ctx(over))
    expect(check(report, 'V2').status).toBe(blocks ? 'fail' : 'pass')
  })
})

describe('V3 matcher self-test', () => {
  it('blocks an alias that belongs to two answers', async () => {
    const answers = base.answers.map((a, i) =>
      i === 1 ? { ...a, aliases: [...a.aliases, base.answers[0]!.canonical] } : a,
    )
    const { report } = await verifyDraft(draftOf(base, { answers }), ctx())
    expect(check(report, 'V3').status).toBe('fail')
    expect(check(report, 'V3').details.join()).toMatch(/collision|self-match/)
    expect(report.outcome).toBe('draft')
  })
})

describe('V4 source policy', () => {
  const only = (urls: string[]) => ({
    sources: urls.map((url) => ({ title: 't', url, sourceRetrievedOn: TODAY })),
  })
  it('blocks Wikipedia as the only source', async () => {
    const { report } = await verifyDraft(
      draftOf(base, only(['https://en.wikipedia.org/wiki/Example'])),
      ctx(),
    )
    expect(check(report, 'V4').status).toBe('fail')
  })
  it('blocks an unlisted host as the only source and says so', async () => {
    const { report } = await verifyDraft(
      draftOf(base, only(['https://made-up-stats.example/top10'])),
      ctx(),
    )
    expect(check(report, 'V4').status).toBe('fail')
    expect(check(report, 'V4').details.join()).toContain('made-up-stats.example')
  })
  it('passes with one Tier 1 source next to Wikipedia', async () => {
    const { report } = await verifyDraft(
      draftOf(base, only(['https://www.ons.gov.uk/x', 'https://en.wikipedia.org/wiki/X'])),
      ctx(),
    )
    expect(check(report, 'V4').status).toBe('pass')
  })
  it.each([
    ['https://www.ons.gov.uk/a', 1],
    ['https://data.worldbank.org/a', 1],
    ['https://ember-energy.org/a', 2],
    ['https://en.wikipedia.org/wiki/A', 3],
    ['https://example.com/a', 3],
    ['https://notworldbank.org/a', 3],
  ])('classifies %s as tier %i', (url, tier) => {
    expect(classifySource(url).tier).toBe(tier)
  })
})

describe('V5 sources fetch', () => {
  it('blocks a hallucinated URL (404)', async () => {
    const { report } = await verifyDraft(
      draftOf(base),
      ctx({ fetchPage: async () => ({ status: 404, text: 'Not found' }) }),
    )
    expect(check(report, 'V5').status).toBe('fail')
    expect(check(report, 'V5').details.join()).toContain('HTTP 404')
    expect(report.outcome).toBe('draft')
  })

  it('blocks a host that does not answer', async () => {
    const { report } = await verifyDraft(
      draftOf(base),
      ctx({ fetchPage: async () => Promise.reject(new Error('ENOTFOUND')) }),
    )
    expect(check(report, 'V5').status).toBe('fail')
    expect(check(report, 'V5').details.join()).toContain('no response')
  })

  it('retries once before failing', async () => {
    let calls = 0
    const flaky = async () =>
      ++calls % 2 === 1 ? { status: 503, text: '' } : { status: 200, text: allAnswers(base) }
    const { report } = await verifyDraft(draftOf(base), ctx({ fetchPage: flaky }))
    expect(check(report, 'V5').status).toBe('pass')
  })

  it('skips offline, and an offline run can never reach needs-review', async () => {
    const { report } = await verifyDraft(draftOf(base), ctx({ fetchPage: undefined }))
    expect(check(report, 'V5').status).toBe('skipped')
    expect(report.outcome).toBe('draft')
  })

  it('warns, without blocking, when no archive copy exists', async () => {
    const { report } = await verifyDraft(draftOf(base), ctx({ archiveUrl: async () => null }))
    expect(check(report, 'V5').status).toBe('pass')
    expect(check(report, 'V5').details.join()).toContain('no archive copy')
  })
})

describe('V6 ranking date', () => {
  it.each([
    ['2025', true],
    ['2024-12', true],
    ['2023', false],
    ['June 2022', false],
    ['unknown', false],
  ])('data-dependent ranking date %s passes: %s', async (date, passes) => {
    const q = draftOf(dataDependent, {
      ranking: {
        ...dataDependent.ranking,
        rankingEffectiveDate: date,
        methodology: `${dataDependent.ranking.methodology} 2025`,
      },
    })
    const { report } = await verifyDraft(q, ctx({}, dataDependent))
    expect(check(report, 'V6').status).toBe(passes ? 'pass' : 'fail')
  })

  it.each([
    ['2026-12', '2026-12-20', 0],
    ['2025', '2026-12-20', 12],
    ['2024-06', '2026-12-20', 30],
    ['March 2024', '2026-12-20', 33],
    ['n/a', '2026-12-20', null],
  ])('monthsOld(%s) = %s', (date, today, months) => {
    expect(monthsOld(date, today)).toBe(months)
  })
})

describe('advisory checks V7 to V10 never block', () => {
  it('V7 warns when the fetched text lacks answers', async () => {
    const { report } = await verifyDraft(
      draftOf(base),
      ctx({ fetchPage: async () => ({ status: 200, text: 'nothing here' }) }),
    )
    expect(check(report, 'V7').status).toBe('warn')
    expect(report.coverage).toBe(0)
    expect(report.outcome).toBe('needs-review')
  })

  it('V8 flags a near-duplicate of a published question', async () => {
    const { report } = await verifyDraft(draftOf(base), ctx({ bank: [base] }))
    expect(check(report, 'V8').status).toBe('warn')
    expect(check(report, 'V8').details.join()).toContain(base.id)
    expect(report.outcome).toBe('needs-review')
  })

  it('V9 lists disagreements from an independent top 10, and is skipped without a provider', async () => {
    const disagree = await verifyDraft(
      draftOf(base),
      ctx({ crossCheck: async () => ['Nowhere', 'Atlantis'] }),
    )
    expect(check(disagree.report, 'V9').status).toBe('warn')
    expect(disagree.report.outcome).toBe('needs-review')
    const none = await verifyDraft(draftOf(base), ctx())
    expect(check(none.report, 'V9').status).toBe('skipped')
  })

  it('V9 passes when the independent answers agree, and tolerates a provider error', async () => {
    const agree = await verifyDraft(
      draftOf(base),
      ctx({ crossCheck: async () => base.answers.map((a) => a.canonical) }),
    )
    expect(check(agree.report, 'V9').status).toBe('pass')
    const broken = await verifyDraft(
      draftOf(base),
      ctx({ crossCheck: async () => Promise.reject(new Error('quota')) }),
    )
    expect(check(broken.report, 'V9').status).toBe('skipped')
  })

  it('V10 lists top-10 answers that need an alias', async () => {
    const answers = base.answers.map((a, i) =>
      i === 0 ? { ...a, canonical: 'Saint-Foo 2nd', aliases: [] } : a,
    )
    const { report } = await verifyDraft(draftOf(base, { answers }), ctx())
    expect(check(report, 'V10').status).toBe('warn')
  })
})

describe('no AI self-approval', () => {
  const claims = [
    {
      verification: { approvalStatus: 'verified', lastVerifiedOn: '2026-12-01', verifiedBy: 'gpt' },
    },
    {
      prompt: 'x'.repeat(120),
      verification: { approvalStatus: 'needs-review', lastVerifiedOn: null },
    },
    {
      checklist: {
        clearAndUnambiguous: true,
        answersVerified: true,
        difficultyAppropriate: true,
        interestingReveal: true,
        reviewerNote: '',
      },
    },
  ]
  it.each(claims.map((c, i) => [i, c] as const))(
    'claim %i is overridden and reported',
    async (_i, over) => {
      const { draft, report } = await verifyDraft(
        draftOf(base, {
          verification: {
            approvalStatus: 'verified',
            lastVerifiedOn: '2026-12-01',
            verifiedBy: 'model',
          },
          ...over,
        }),
        ctx(),
      )
      expect(['draft', 'needs-review']).toContain(statusOf(draft))
      expect((draft as Question).verification.verifiedBy).toBeUndefined()
      expect((draft as Question).verification.lastVerifiedOn).toBeNull()
      expect(Object.values((draft as Question).checklist).filter((v) => v === true)).toEqual([])
      expect(report.statusOverride).toContain('only a human reviewer can approve')
      if (_i === 1) expect(statusOf(draft)).toBe('draft')
    },
  )

  it('judges a self-verified draft on its merits instead of rejecting it for claiming verified', async () => {
    const { report } = await verifyDraft(
      draftOf(base, {
        verification: {
          approvalStatus: 'verified',
          lastVerifiedOn: '2026-12-01',
          verifiedBy: 'model',
        },
      }),
      ctx(),
    )
    expect(check(report, 'V1').status).toBe('pass')
    expect(report.outcome).toBe('needs-review')
  })

  it('forceStatus works on any input, including junk', () => {
    expect(statusOf(forceStatus(null, 'draft'))).toBe('draft')
    expect(
      statusOf(forceStatus({ verification: { approvalStatus: 'verified' } }, 'needs-review')),
    ).toBe('needs-review')
  })

  it('reports nothing when the draft claimed nothing', async () => {
    const { report } = await verifyDraft(draftOf(base), ctx())
    expect(report.statusOverride).toBeNull()
  })
})

describe('registries and audit log', () => {
  it('no published question uses a retired id', () => {
    const ids = new Set(retired.map((r) => r.id))
    expect(seedQuestions.filter((q) => ids.has(q.id)).map((q) => q.id)).toEqual([])
  })

  it('every retired id is kebab-case with a date and a reason', () => {
    for (const r of retired) {
      expect(r.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(r.retiredOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(r.reason.length).toBeGreaterThan(3)
    }
  })

  it.each([
    ['an appended line', 'a\nb\n', 'a\nb\nc\n', true],
    ['no change', 'a\nb\n', 'a\nb\n', true],
    ['an edited line', 'a\nb\n', 'a\nB\nc\n', false],
    ['a deleted line', 'a\nb\n', 'a\n', false],
    ['a reordered pair', 'a\nb\n', 'b\na\n', false],
    ['a line inserted before the end', 'a\nb\n', 'a\nx\nb\n', false],
    ['a new file', '', 'a\n', true],
  ])('the log guard on %s', (_name, before, after, ok) => {
    expect(isAppendOnly(before, after).ok).toBe(ok)
  })

  it('appendLog writes one JSON line per entry, never rewriting earlier ones', () => {
    const path = join(mkdtempSync(join(tmpdir(), 't10-log-')), 'log.jsonl')
    const entry = {
      at: 'x',
      actor: 'pipeline',
      action: 'verify' as const,
      id: 'q',
      contentVersion: 1,
      fromStatus: 'draft',
      toStatus: 'needs-review',
    }
    appendLog(path, entry)
    appendLog(path, { ...entry, id: 'r' })
    const lines = read(path, 'utf8').trim().split('\n')
    expect(lines.map((l) => JSON.parse(l).id)).toEqual(['q', 'r'])
  })

  it('the committed log is valid JSON lines', () => {
    const text = readFileSync(join(import.meta.dirname, '../editorial-log.jsonl'), 'utf8')
    for (const line of text.split('\n').filter(Boolean))
      expect(() => JSON.parse(line)).not.toThrow()
  })
})
