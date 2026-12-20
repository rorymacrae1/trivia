import { normalize, type Question } from '@t10/domain'
import { answersMissingAliases } from '@t10/domain/quality'
import { questionSchema } from '@t10/domain/question.schema'
import { lintQuestion } from '../src/lint'
import { sha256 } from './log'
import { classifySource, defaultTiers, type SourceTiers } from './sources'

/** ADR-0014 §2. `blocking` checks gate `needs-review`; the rest are shown to the reviewer. */
export type CheckStatus = 'pass' | 'fail' | 'warn' | 'info' | 'skipped'

export interface CheckResult {
  id: string
  name: string
  blocking: boolean
  status: CheckStatus
  details: string[]
}

export interface SourceEvidence {
  url: string
  status: number | null
  sha256: string | null
  archiveUrl: string | null
  fetchedAt: string
}

export interface VerifyReport {
  schemaVersion: 1
  id: string | null
  contentVersion: number | null
  generatedAt: string
  outcome: 'draft' | 'needs-review'
  /** Why the pipeline refused or changed what the draft claimed about itself. */
  statusOverride: string | null
  checks: CheckResult[]
  sourceEvidence: SourceEvidence[]
  /** V7: share of the ten canonical answers found in the fetched source text, 0..1. */
  coverage: number | null
}

export interface FetchedPage {
  status: number
  text: string
}

export interface VerifyContext {
  /** YYYY-MM-DD, injected so checks are deterministic. */
  today: string
  now: () => string
  /** Published questions (id → contentVersion) and the full bank for V8. */
  bank: readonly Question[]
  /** Other drafts in the same run or folder, by id. */
  otherDrafts: readonly Question[]
  retiredIds: ReadonlySet<string>
  tiers?: SourceTiers
  /** Network (V5, V7). Absent means offline: those checks are skipped and the draft cannot reach needs-review. */
  fetchPage?: (url: string) => Promise<FetchedPage>
  archiveUrl?: (url: string) => Promise<string | null>
  /** V9: an independent top 10 for the question as asked, produced without seeing the draft's answers. */
  crossCheck?: (q: Question) => Promise<string[]>
}

const result = (
  id: string,
  name: string,
  blocking: boolean,
  status: CheckStatus,
  details: string[] = [],
): CheckResult => ({ id, name, blocking, status, details })

const words = (text: string) =>
  new Set(
    normalize(text)
      .split(' ')
      .filter((w) => w.length > 2),
  )
const jaccard = (a: Set<string>, b: Set<string>) => {
  const both = [...a].filter((w) => b.has(w)).length
  return both / (a.size + b.size - both || 1)
}

/** Months between a ranking date ("2024", "2024-06", "June 2024") and `today`; a bare year counts as its December. */
export function monthsOld(effectiveDate: string, today: string): number | null {
  const year = /\b(1[5-9]|20)\d{2}\b/.exec(effectiveDate)?.[0]
  if (!year) return null
  const month =
    /\b(?:\d{4})-(0[1-9]|1[0-2])\b/.exec(effectiveDate)?.[1] ??
    String(
      [
        'jan',
        'feb',
        'mar',
        'apr',
        'may',
        'jun',
        'jul',
        'aug',
        'sep',
        'oct',
        'nov',
        'dec',
      ].findIndex((m) => new RegExp(`\\b${m}`, 'i').test(effectiveDate)) + 1 || 12,
    )
  const [ty, tm] = today.split('-').map(Number) as [number, number]
  return ty * 12 + tm - (Number(year) * 12 + Number(month))
}

function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
}

async function fetchWithRetry(ctx: VerifyContext, url: string): Promise<FetchedPage | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const page = await (ctx.fetchPage as NonNullable<VerifyContext['fetchPage']>)(url)
      if (page.status === 200) return page
      if (attempt === 1) return page
    } catch {
      if (attempt === 1) return null
    }
  }
  return null
}

/** Runs V1–V10 on one raw draft (any JSON) and returns the draft as the pipeline leaves it, plus its report. */
export async function verifyDraft(
  raw: unknown,
  ctx: VerifyContext,
): Promise<{ draft: unknown; report: VerifyReport }> {
  const generatedAt = ctx.now()
  const checks: CheckResult[] = []
  const evidence: SourceEvidence[] = []
  const tiers = ctx.tiers ?? defaultTiers
  const rawId = (raw as { id?: unknown } | null)?.id
  const rawVersion = (raw as { contentVersion?: unknown } | null)?.contentVersion

  // Neutralise any self-approval first, so the checks judge the draft as the pipeline will keep it (a claimed
  // `verified` would otherwise fail the schema's own verified rules instead of being reset to a draft).
  const parsed = questionSchema.safeParse(forceStatus(raw, 'draft'))
  if (!parsed.success) {
    checks.push(
      result(
        'V1',
        'Schema and content lint',
        true,
        'fail',
        parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
      ),
    )
    for (const [id, name] of [
      ['V2', 'Id is new and not retired'],
      ['V3', 'Matcher self-test'],
      ['V4', 'Source policy'],
      ['V5', 'Sources fetch with HTTP 200'],
      ['V6', 'Ranking date is recent'],
    ] as const) {
      checks.push(result(id, name, true, 'skipped', ['needs a schema-valid question (V1)']))
    }
    return {
      draft: forceStatus(raw, 'draft'),
      report: {
        schemaVersion: 1,
        id: typeof rawId === 'string' ? rawId : null,
        contentVersion: typeof rawVersion === 'number' ? rawVersion : null,
        generatedAt,
        outcome: 'draft',
        statusOverride: overrideNote(raw, 'draft'),
        checks,
        sourceEvidence: evidence,
        coverage: null,
      },
    }
  }
  const q = parsed.data

  // V1 content lint, V3 matcher.
  const findings = lintQuestion(q)
  const content = findings.filter((f) => f.group === 'content')
  const matching = findings.filter((f) => f.group === 'matching')
  checks.push(
    result(
      'V1',
      'Schema and content lint',
      true,
      content.length ? 'fail' : 'pass',
      content.map((f) => `${f.rule}: ${f.message}`),
    ),
  )

  // V2 id.
  const v2: string[] = []
  const published = ctx.bank.find((b) => b.id === q.id)
  if (ctx.retiredIds.has(q.id)) v2.push(`${q.id} is in retired-ids.json and can never be reused`)
  if (published && q.contentVersion !== published.contentVersion + 1) {
    v2.push(
      `${q.id} is already published at version ${published.contentVersion}; an edit must be version ${published.contentVersion + 1}`,
    )
  }
  if (ctx.otherDrafts.some((d) => d.id === q.id)) v2.push(`another draft already uses ${q.id}`)
  checks.push(
    result(
      'V2',
      'Id is new and not retired',
      true,
      v2.length ? 'fail' : 'pass',
      v2.length ? v2 : published ? [`edit of published ${q.id} (version ${q.contentVersion})`] : [],
    ),
  )

  checks.push(
    result(
      'V3',
      'Matcher self-test',
      true,
      matching.length ? 'fail' : 'pass',
      matching.map((f) => `${f.rule}: ${f.message}`),
    ),
  )

  // V4 source policy.
  const classes = q.sources.map((s) => ({ url: s.url, ...classifySource(s.url, tiers) }))
  const v4: string[] = []
  if (!classes.some((c) => c.tier <= 2))
    v4.push('needs at least one Tier 1 or Tier 2 source (Wikipedia and unlisted hosts are Tier 3)')
  const unlisted = [...new Set(classes.filter((c) => c.tier === 3 && !c.listed).map((c) => c.host))]
  checks.push(
    result('V4', 'Source policy', true, v4.length ? 'fail' : 'pass', [
      ...v4,
      ...unlisted.map(
        (h) =>
          `${h} is in no tier list: counted as Tier 3 (add it to pipeline/sources.json if it deserves a tier)`,
      ),
    ]),
  )

  // V5 fetch every source (network).
  const pages: string[] = []
  if (!ctx.fetchPage) {
    checks.push(
      result('V5', 'Sources fetch with HTTP 200', true, 'skipped', [
        'offline run: network checks were not made',
      ]),
    )
  } else {
    const failures: string[] = []
    const fetchedAt = ctx.now()
    for (const s of q.sources) {
      const page = await fetchWithRetry(ctx, s.url)
      const ok = page?.status === 200
      if (!ok) failures.push(`${s.url}: ${page ? `HTTP ${page.status}` : 'no response'}`)
      let archive: string | null = null
      if (ok && ctx.archiveUrl) {
        try {
          archive = await ctx.archiveUrl(s.url)
        } catch {
          archive = null
        }
      }
      if (ok) pages.push(stripHtml(page.text))
      evidence.push({
        url: s.url,
        status: page?.status ?? null,
        sha256: ok ? sha256(page.text) : null,
        archiveUrl: archive,
        fetchedAt,
      })
    }
    const noArchive = evidence
      .filter((e) => e.status === 200 && !e.archiveUrl)
      .map((e) => `no archive copy found for ${e.url}`)
    checks.push(
      result('V5', 'Sources fetch with HTTP 200', true, failures.length ? 'fail' : 'pass', [
        ...failures,
        ...noArchive,
      ]),
    )
  }

  // V6 ranking date for data-dependent content.
  if (q.contentType !== 'data-dependent') {
    checks.push(
      result('V6', 'Ranking date is recent', true, 'pass', [
        'objective content: not date-dependent',
      ]),
    )
  } else {
    const age = monthsOld(q.ranking.rankingEffectiveDate, ctx.today)
    checks.push(
      result(
        'V6',
        'Ranking date is recent',
        true,
        age !== null && age <= 24 ? 'pass' : 'fail',
        age === null
          ? [`cannot read a date from "${q.ranking.rankingEffectiveDate}"`]
          : age > 24
            ? [`ranking date is ${age} months old (limit 24)`]
            : [],
      ),
    )
  }

  // V7 answer coverage in the fetched text (advisory).
  let coverage: number | null = null
  if (pages.length === 0) {
    checks.push(
      result('V7', 'Answer coverage in sources', false, 'skipped', ['no source text was fetched']),
    )
  } else {
    const haystack = normalize(pages.join(' '))
    const missing = q.answers
      .filter((a) => !haystack.includes(normalize(a.canonical)))
      .map((a) => `#${a.rank} ${a.canonical}`)
    coverage = (10 - missing.length) / 10
    checks.push(
      result('V7', 'Answer coverage in sources', false, missing.length ? 'warn' : 'pass', [
        `${10 - missing.length} of 10 answers found in the source text`,
        ...missing.map((m) => `not found: ${m} (script-rendered tables give false misses)`),
      ]),
    )
  }

  // V8 near-duplicates (advisory).
  const mine = words(q.prompt)
  const metric = normalize(q.ranking.metric)
  const dupes = [...ctx.bank, ...ctx.otherDrafts]
    .filter(
      (o) =>
        o.id !== q.id &&
        o.categoryId === q.categoryId &&
        (normalize(o.ranking.metric) === metric || jaccard(mine, words(o.prompt)) >= 0.6),
    )
    .map((o) => `${o.id}: "${o.prompt}"`)
  checks.push(result('V8', 'Duplicate scan', false, dupes.length ? 'warn' : 'pass', dupes))

  // V9 independent cross-check (advisory, never approves).
  if (!ctx.crossCheck) {
    checks.push(
      result('V9', 'Independent cross-check', false, 'skipped', [
        'no cross-check provider configured',
      ]),
    )
  } else {
    try {
      const theirs = new Set((await ctx.crossCheck(q)).map(normalize))
      const differs = q.answers
        .filter((a) => ![a.canonical, ...a.aliases].some((t) => theirs.has(normalize(t))))
        .map((a) => `#${a.rank} ${a.canonical} is not in the independent top 10`)
      checks.push(
        result('V9', 'Independent cross-check', false, differs.length ? 'warn' : 'pass', differs),
      )
    } catch (e) {
      checks.push(
        result('V9', 'Independent cross-check', false, 'skipped', [
          `cross-check failed: ${(e as Error).message}`,
        ]),
      )
    }
  }

  // V10 alias gaps (advisory).
  const gaps = answersMissingAliases(q)
  checks.push(result('V10', 'Alias gaps', false, gaps.length ? 'warn' : 'pass', gaps))

  const outcome = checks.every((c) => !c.blocking || c.status === 'pass') ? 'needs-review' : 'draft'
  const checkedAt = ctx.today
  // sourceRetrievedOn records the retrieval this run made.
  const retrieved = new Set(evidence.filter((e) => e.status === 200).map((e) => e.url))
  const forced = forceStatus(
    {
      ...q,
      sources: q.sources.map((s) =>
        retrieved.has(s.url) ? { ...s, sourceRetrievedOn: checkedAt } : s,
      ),
    },
    outcome,
  )
  return {
    draft: forced,
    report: {
      schemaVersion: 1,
      id: q.id,
      contentVersion: q.contentVersion,
      generatedAt,
      outcome,
      statusOverride: overrideNote(raw, outcome),
      checks,
      sourceEvidence: evidence,
      coverage,
    },
  }
}

const HUMAN_ITEMS = [
  'clearAndUnambiguous',
  'answersVerified',
  'difficultyAppropriate',
  'interestingReveal',
] as const

/**
 * Only a human action can reach `verified` (ADR-0014 §1). Whatever a draft claims, the pipeline leaves it
 * `draft` or `needs-review`, with no approver and the four human checklist items unticked.
 */
export function forceStatus(draft: unknown, status: 'draft' | 'needs-review'): unknown {
  const d = (draft ?? {}) as Record<string, unknown>
  const verification = { ...((d.verification as Record<string, unknown> | undefined) ?? {}) }
  verification.approvalStatus = status
  verification.lastVerifiedOn = null
  delete verification.verifiedBy
  const checklist = { ...((d.checklist as Record<string, unknown> | undefined) ?? {}) }
  for (const k of HUMAN_ITEMS) checklist[k] = false
  return { ...d, verification, checklist }
}

/** What the draft claimed that the pipeline overrode, or null when it claimed nothing it may not claim. */
export function overrideNote(draft: unknown, status: 'draft' | 'needs-review'): string | null {
  const d = (draft ?? {}) as {
    verification?: { approvalStatus?: unknown; verifiedBy?: unknown }
    checklist?: Record<string, unknown>
  }
  const claimed = d.verification?.approvalStatus
  const ticked = HUMAN_ITEMS.filter((k) => d.checklist?.[k] === true)
  const parts: string[] = []
  if (typeof claimed === 'string' && claimed !== status && claimed !== 'draft')
    parts.push(`claimed status "${claimed}", set to "${status}"`)
  if (d.verification?.verifiedBy) parts.push('removed verifiedBy')
  if (ticked.length > 0) parts.push(`cleared human checklist items: ${ticked.join(', ')}`)
  return parts.length > 0 ? `${parts.join('; ')} (only a human reviewer can approve)` : null
}

export type { Question }
