/**
 * `npm run content:verify [-- <draft files or folders>] [--offline]` (ADR-0014 §2).
 * Runs V1–V10 on drafts, writes `<id>.report.json` beside each, leaves the draft `draft` or `needs-review`
 * (never `verified`), and appends one line per draft to editorial-log.jsonl. Network checks run here only.
 */
import { existsSync } from 'node:fs'
import type { Question } from '@t10/domain'
import { questionSchema } from '@t10/domain/question.schema'
import { seedQuestions } from '../src/seedQuestions'
import {
  DRAFTS_DIR,
  LOG_PATH,
  RETIRED_PATH,
  draftFiles,
  readJson,
  reportPathOf,
  writeJson,
} from '../pipeline/files'
import { appendLog, sha256 } from '../pipeline/log'
import { verifyDraft, type FetchedPage } from '../pipeline/verify'

const args = process.argv.slice(2)
const offline = args.includes('--offline')
const targets = args.filter((a) => !a.startsWith('--'))
const files = draftFiles(targets.length > 0 ? targets : existsSync(DRAFTS_DIR) ? [DRAFTS_DIR] : [])

const retired = new Set((readJson(RETIRED_PATH) as { id: string }[]).map((r) => r.id))
const parsedDrafts = new Map<string, Question>()
for (const f of files) {
  const p = questionSchema.safeParse(readJson(f))
  if (p.success) parsedDrafts.set(f, p.data)
}

async function fetchPage(url: string): Promise<FetchedPage> {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Top10TriviaContentVerify/1.0',
      accept: 'text/html,application/json,text/plain,*/*',
    },
    signal: AbortSignal.timeout(20_000),
  })
  return { status: res.status, text: await res.text() }
}

async function archiveUrl(url: string): Promise<string | null> {
  const res = await fetch(`https://archive.org/wayback/available?url=${encodeURIComponent(url)}`, {
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) return null
  const body = (await res.json()) as { archived_snapshots?: { closest?: { url?: string } } }
  return body.archived_snapshots?.closest?.url ?? null
}

const now = () => new Date().toISOString()
let drafts = 0
let reviewable = 0
for (const file of files) {
  const raw = readJson(file)
  const others = [...parsedDrafts.entries()].filter(([f]) => f !== file).map(([, q]) => q)
  const { draft, report } = await verifyDraft(raw, {
    today: now().slice(0, 10),
    now,
    bank: seedQuestions,
    otherDrafts: others,
    retiredIds: retired,
    ...(offline ? {} : { fetchPage, archiveUrl }),
  })
  writeJson(file, draft)
  writeJson(reportPathOf(file), report)
  const from =
    (raw as { verification?: { approvalStatus?: string } } | null)?.verification?.approvalStatus ??
    null
  appendLog(LOG_PATH, {
    at: report.generatedAt,
    actor: 'pipeline',
    action: 'verify',
    id: report.id ?? file,
    contentVersion: report.contentVersion ?? 0,
    fromStatus: from,
    toStatus: report.outcome,
    note: report.statusOverride ?? undefined,
    reportHash: sha256(JSON.stringify(report)),
  })
  drafts++
  if (report.outcome === 'needs-review') reviewable++
  const failed = report.checks.filter((c) => c.blocking && c.status !== 'pass')
  console.log(
    `${report.outcome === 'needs-review' ? '✔' : '✖'} ${report.id ?? file} → ${report.outcome}`,
  )
  for (const c of failed)
    console.log(
      `    ${c.id} ${c.name}: ${c.status}${c.details.length ? ` (${c.details.join('; ')})` : ''}`,
    )
}
console.log(
  `\n${drafts} draft(s): ${reviewable} need review, ${drafts - reviewable} stay draft.${offline ? ' Offline run: V5 was skipped, so no draft can reach needs-review.' : ''}`,
)
