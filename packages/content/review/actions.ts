import { existsSync, rmSync, writeFileSync } from 'node:fs'
import type { Question } from '@t10/domain'
import { questionSchema } from '@t10/domain/question.schema'
import { lintQuestion } from '../src/lint'
import { draftFiles, readJson, reportPathOf, writeJson } from '../pipeline/files'
import { appendLog, type LogEntry } from '../pipeline/log'
import { forceStatus, type VerifyReport } from '../pipeline/verify'
import { formatBank } from './bankFormat'
import { readBank } from './quota'
import type { Workspace } from './workspace'

/** A refusal the UI shows as-is (HTTP 400/404/409). */
export class ReviewError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

export interface DraftSummary {
  id: string
  categoryId: string | null
  difficulty: string | null
  prompt: string
  status: string
  /** needs-review drafts are the queue; the rest need fixing or a re-run of content:verify. */
  reviewable: boolean
  failed: string[]
}

export interface DraftDetail {
  draft: Question
  report: VerifyReport | null
  /** Set when the file changed after the report was made: the report no longer describes it. */
  isEditOfPublished: boolean
}

const CHECKLIST = [
  'clearAndUnambiguous',
  'answersVerified',
  'difficultyAppropriate',
  'interestingReveal',
] as const
export type ChecklistKey = (typeof CHECKLIST)[number]

interface Located {
  file: string
  raw: unknown
}

function locate(ws: Workspace, id: string): Located {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new ReviewError('not a valid id', 400)
  // The path comes from the folder listing, never from the request.
  for (const file of existsSync(ws.draftsDir) ? draftFiles([ws.draftsDir]) : []) {
    const raw = readJson(file)
    if ((raw as { id?: unknown } | null)?.id === id) return { file, raw }
  }
  throw new ReviewError(`no draft with id ${id}`, 404)
}

const reportOf = (file: string): VerifyReport | null =>
  existsSync(reportPathOf(file)) ? (readJson(reportPathOf(file)) as VerifyReport) : null

export function listDrafts(ws: Workspace): DraftSummary[] {
  const files = existsSync(ws.draftsDir) ? draftFiles([ws.draftsDir]) : []
  return files.flatMap((file): DraftSummary[] => {
    const raw = readJson(file) as Partial<Question> | null
    if (!raw || typeof raw.id !== 'string') return []
    const report = reportOf(file)
    const status = raw.verification?.approvalStatus ?? 'draft'
    return [
      {
        id: raw.id,
        categoryId: raw.categoryId ?? null,
        difficulty: raw.difficulty ?? null,
        prompt: raw.prompt ?? '',
        status,
        reviewable: status === 'needs-review' && report?.outcome === 'needs-review',
        failed: report
          ? report.checks.filter((c) => c.blocking && c.status !== 'pass').map((c) => c.id)
          : ['not verified yet'],
      },
    ]
  })
}

export function getDraft(ws: Workspace, id: string): DraftDetail {
  const { file, raw } = locate(ws, id)
  const parsed = questionSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ReviewError(
      `draft ${id} is not schema-valid: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
      409,
    )
  }
  return {
    draft: parsed.data,
    report: reportOf(file),
    isEditOfPublished: readBank(ws).some((q) => q.id === id),
  }
}

const log = (ws: Workspace, entry: Omit<LogEntry, 'at' | 'actor'>) =>
  appendLog(ws.logPath, { at: ws.now().toISOString(), actor: ws.reviewer, ...entry })

function removeDraft(file: string) {
  rmSync(file)
  rmSync(reportPathOf(file), { force: true })
}

export interface ApproveInput {
  checklist: Partial<Record<ChecklistKey, boolean>>
  note?: string
  reviewSeconds?: number
}

/** Approve: all four human checklist items ticked, automation passed, then the question joins the bank (ADR-0014 §3). */
export function approve(
  ws: Workspace,
  id: string,
  input: ApproveInput,
): { id: string; verified: number } {
  const { file } = locate(ws, id)
  const { draft, report } = getDraft(ws, id)
  if (draft.verification.approvalStatus !== 'needs-review' || report?.outcome !== 'needs-review') {
    throw new ReviewError(
      'only a draft that passed content:verify (needs-review) can be approved; run it again',
      409,
    )
  }
  if (report.id !== draft.id || report.contentVersion !== draft.contentVersion) {
    throw new ReviewError(
      'the verify report is for a different version of this draft; run content:verify again',
      409,
    )
  }
  const missing = CHECKLIST.filter((k) => input.checklist[k] !== true)
  if (missing.length > 0)
    throw new ReviewError(`tick every checklist item first (missing: ${missing.join(', ')})`)
  const note = (input.note ?? '').trim()
  if (report.checks.some((c) => c.id === 'V9' && c.status === 'warn') && note === '') {
    throw new ReviewError(
      'the independent cross-check disagreed with some answers: say in the note how you resolved it',
    )
  }

  const today = ws.now().toISOString().slice(0, 10)
  const verified = {
    ...draft,
    verification: {
      ...draft.verification,
      approvalStatus: 'verified' as const,
      lastVerifiedOn: today,
      verifiedBy: ws.reviewer,
    },
    checklist: {
      clearAndUnambiguous: true,
      answersVerified: true,
      difficultyAppropriate: true,
      interestingReveal: true,
      reviewerNote: note,
    },
  }
  const parsed = questionSchema.safeParse(verified)
  if (!parsed.success)
    throw new ReviewError(`not approvable: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
  const findings = lintQuestion(parsed.data)
  if (findings.length > 0)
    throw new ReviewError(`content lint fails: ${findings.map((f) => f.rule).join(', ')}`)

  const bank = readBank(ws)
  const at = bank.findIndex((q) => q.id === id)
  if (at >= 0) {
    if (parsed.data.contentVersion !== (bank[at] as Question).contentVersion + 1) {
      throw new ReviewError(
        `${id} is published at version ${(bank[at] as Question).contentVersion}; an edit must be version ${(bank[at] as Question).contentVersion + 1}`,
        409,
      )
    }
    bank[at] = parsed.data
  } else {
    bank.push(parsed.data)
  }
  writeFileSync(ws.bankPath, formatBank(bank))
  removeDraft(file)
  log(ws, {
    action: 'approve',
    id,
    contentVersion: draft.contentVersion,
    fromStatus: 'needs-review',
    toStatus: 'verified',
    checklist: parsed.data.checklist as unknown as Record<string, boolean>,
    note: note || undefined,
    reportHash: undefined,
    reviewSeconds: input.reviewSeconds,
  })
  return { id, verified: bank.filter((q) => q.verification.approvalStatus === 'verified').length }
}

/** Back to `draft` with the reviewer's note; the file stays for a fix and a new content:verify. */
export function requestChanges(
  ws: Workspace,
  id: string,
  input: { note?: string; reviewSeconds?: number },
): void {
  const { file, raw } = locate(ws, id)
  const note = (input.note ?? '').trim()
  if (note === '') throw new ReviewError('say what needs changing')
  const draft = forceStatus(raw, 'draft') as {
    checklist: Record<string, unknown>
    contentVersion: number
  }
  draft.checklist.reviewerNote = note
  writeJson(file, draft)
  log(ws, {
    action: 'request-changes',
    id,
    contentVersion: draft.contentVersion,
    fromStatus: statusOf(raw),
    toStatus: 'draft',
    note,
    reviewSeconds: input.reviewSeconds,
  })
}

/** Reject retires the id for ever (never reused), unless the draft was an edit of a published question. */
export function reject(
  ws: Workspace,
  id: string,
  input: { reason?: string; reviewSeconds?: number },
): { retired: boolean } {
  const { file, raw } = locate(ws, id)
  const reason = (input.reason ?? '').trim()
  if (reason === '') throw new ReviewError('give a reason: it is recorded with the retired id')
  const published = readBank(ws).some((q) => q.id === id)
  if (!published) {
    const retired = readJson(ws.retiredPath) as { id: string; retiredOn: string; reason: string }[]
    retired.push({ id, retiredOn: ws.now().toISOString().slice(0, 10), reason })
    writeJson(ws.retiredPath, retired)
  }
  removeDraft(file)
  log(ws, {
    action: 'reject',
    id,
    contentVersion: (raw as { contentVersion?: number }).contentVersion ?? 0,
    fromStatus: statusOf(raw),
    toStatus: published ? 'draft-discarded' : 'retired',
    note: reason,
    reviewSeconds: input.reviewSeconds,
  })
  return { retired: !published }
}

/** Replaces a draft with edited JSON. It must still be schema-valid; it drops back to `draft` and needs a new verify. */
export function edit(ws: Workspace, id: string, json: string): void {
  const { file, raw } = locate(ws, id)
  let next: unknown
  try {
    next = JSON.parse(json)
  } catch {
    throw new ReviewError('that is not valid JSON')
  }
  if ((next as { id?: unknown } | null)?.id !== id)
    throw new ReviewError('the id cannot be changed')
  const forced = forceStatus(next, 'draft')
  const parsed = questionSchema.safeParse(forced)
  if (!parsed.success)
    throw new ReviewError(
      `not schema-valid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    )
  writeJson(file, parsed.data)
  rmSync(reportPathOf(file), { force: true })
  log(ws, {
    action: 'edit',
    id,
    contentVersion: parsed.data.contentVersion,
    fromStatus: statusOf(raw),
    toStatus: 'draft',
    note: 'edited in the review app; content:verify must run again',
  })
}

const statusOf = (raw: unknown): string | null =>
  (raw as { verification?: { approvalStatus?: string } } | null)?.verification?.approvalStatus ??
  null
