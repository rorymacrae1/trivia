import { readFileSync } from 'node:fs'
import type { Question } from '@t10/domain'
import { DIFFICULTIES, type Difficulty } from '../src/categories'
import type { Workspace } from './workspace'

/** ADR-0014 §8 gates: closed beta and public launch, split evenly over category × difficulty cells. */
export const GATES = { beta: 540, launch: 1080 } as const

export interface QuotaCell {
  categoryId: string
  label: string
  difficulty: Difficulty
  verified: number
  /** Share of the launch gate this cell should hold. */
  target: number
  gap: number
}

export interface Quota {
  cells: QuotaCell[]
  verified: number
  gates: typeof GATES
  /** Consecutive days from today with a non-prototype schedule entry. */
  scheduleHorizonDays: number
}

export const readBank = (ws: Workspace): Question[] =>
  JSON.parse(readFileSync(ws.bankPath, 'utf8')) as Question[]

export function computeQuota(ws: Workspace, bank: readonly Question[], schedule: unknown): Quota {
  const target = Math.ceil(GATES.launch / (ws.categories.length * DIFFICULTIES.length))
  const verified = bank.filter((q) => q.verification.approvalStatus === 'verified')
  const cells = ws.categories.flatMap((c) =>
    DIFFICULTIES.map((difficulty): QuotaCell => {
      const n = verified.filter((q) => q.categoryId === c.id && q.difficulty === difficulty).length
      return {
        categoryId: c.id,
        label: c.label,
        difficulty,
        verified: n,
        target,
        gap: Math.max(0, target - n),
      }
    }),
  )
  const entries =
    (schedule as { entries?: Record<string, { prototype?: boolean }> } | null)?.entries ?? {}
  let horizon = 0
  const day = new Date(
    Date.UTC(ws.now().getUTCFullYear(), ws.now().getUTCMonth(), ws.now().getUTCDate()),
  )
  for (;;) {
    const entry = entries[day.toISOString().slice(0, 10)]
    if (!entry || entry.prototype) break
    horizon++
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return { cells, verified: verified.length, gates: GATES, scheduleHorizonDays: horizon }
}
