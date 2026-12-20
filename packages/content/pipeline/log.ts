import { createHash } from 'node:crypto'
import { appendFileSync } from 'node:fs'

/** One line of packages/content/editorial-log.jsonl (ADR-0014 §7). Append-only. */
export interface LogEntry {
  at: string
  actor: string
  action: 'draft' | 'verify' | 'approve' | 'request-changes' | 'reject' | 'edit' | 'publish'
  id: string
  contentVersion: number
  fromStatus: string | null
  toStatus: string
  checklist?: Record<string, boolean>
  note?: string
  reportHash?: string
  reviewSeconds?: number
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

export function appendLog(path: string, entry: LogEntry): void {
  appendFileSync(path, `${JSON.stringify(entry)}\n`)
}

const lines = (text: string) => text.split('\n').filter((l) => l !== '')

/** True when `next` keeps every line of `previous` unchanged and in place, adding only after them. */
export function isAppendOnly(previous: string, next: string): { ok: boolean; problem?: string } {
  const before = lines(previous)
  const after = lines(next)
  if (after.length < before.length) {
    return { ok: false, problem: `${before.length - after.length} line(s) were deleted` }
  }
  for (const [i, line] of before.entries()) {
    if (after[i] !== line) return { ok: false, problem: `line ${i + 1} was edited` }
  }
  return { ok: true }
}
