import { DAILY_TIME_ZONE, addDays, isDateKey } from '../dateKey'
import { DIFFICULTIES, type Difficulty, type Question } from '../question'
import { DAILY_ROUND_SIZE, DAILY_SALT, selectDailyIds } from './select'

export interface ScheduleRef {
  id: string
  contentVersion: number
}

export interface ScheduleEntry {
  generatedAt: string
  /** Contains questions that are not `verified`. Never imported into production (ADR-0007 §5). */
  prototype: boolean
  easy: ScheduleRef[]
  medium: ScheduleRef[]
  hard: ScheduleRef[]
}

export interface DailyScheduleFile {
  schemaVersion: 1
  timeZone: typeof DAILY_TIME_ZONE
  salt: string
  entries: Record<string, ScheduleEntry>
}

export interface ExtendOptions {
  /** London date key of "today". An empty schedule starts here. */
  today: string
  days: number
  generatedAt: string
  allowDraft: boolean
}

export function emptySchedule(): DailyScheduleFile {
  return { schemaVersion: 1, timeZone: DAILY_TIME_ZONE, salt: DAILY_SALT, entries: {} }
}

/** Throws unless every entry in `before` is present and identical in `after`. */
export function assertAppendOnly(before: DailyScheduleFile, after: DailyScheduleFile): void {
  for (const [key, entry] of Object.entries(before.entries)) {
    if (JSON.stringify(after.entries[key]) !== JSON.stringify(entry)) {
      throw new Error(`Refusing to change existing schedule entry ${key}`)
    }
  }
}

/** Throws when a current or future entry pins an unknown id or a stale contentVersion. */
function assertFreshPins(file: DailyScheduleFile, bank: readonly Question[], today: string): void {
  const byId = new Map(bank.map((q) => [q.id, q]))
  for (const [key, entry] of Object.entries(file.entries)) {
    if (key < today) continue
    for (const d of DIFFICULTIES) {
      for (const ref of entry[d]) {
        const q = byId.get(ref.id)
        if (!q || q.contentVersion !== ref.contentVersion) {
          throw new Error(
            `Entry ${key} pins ${ref.id}@${ref.contentVersion}, which the bank no longer has`,
          )
        }
      }
    }
  }
}

/** Returns a new file with `days` entries appended after the latest key. Never edits existing entries. */
export function extendSchedule(
  file: DailyScheduleFile,
  bank: readonly Question[],
  options: ExtendOptions,
): DailyScheduleFile {
  if (!isDateKey(options.today)) throw new Error(`Invalid date key: ${options.today}`)
  assertFreshPins(file, bank, options.today)
  const statuses = options.allowDraft ? (['verified', 'draft'] as const) : (['verified'] as const)
  const byId = new Map(bank.map((q) => [q.id, q]))
  const latest = Object.keys(file.entries).sort().at(-1)
  const entries = { ...file.entries }
  let key = latest ? addDays(latest, 1) : options.today

  for (let i = 0; i < options.days; i++, key = addDays(key, 1)) {
    const ids = selectDailyIds(key, bank, { statuses })
    if (DIFFICULTIES.some((d) => ids[d].length < DAILY_ROUND_SIZE)) {
      throw new Error(
        `Not enough eligible questions for ${key}${options.allowDraft ? '' : ' (pass --allow-draft for the prototype)'}`,
      )
    }
    const refs = (d: Difficulty): ScheduleRef[] =>
      ids[d].map((id) => ({ id, contentVersion: (byId.get(id) as Question).contentVersion }))
    const all = DIFFICULTIES.flatMap((d) => ids[d])
    entries[key] = {
      generatedAt: options.generatedAt,
      prototype: all.some((id) => byId.get(id)?.verification.approvalStatus !== 'verified'),
      easy: refs('easy'),
      medium: refs('medium'),
      hard: refs('hard'),
    }
  }
  const next = { ...file, entries }
  assertAppendOnly(file, next)
  return next
}

/** Keys are consecutive London dates, oldest first. */
export function isContiguous(file: DailyScheduleFile): boolean {
  const keys = Object.keys(file.entries).sort()
  return keys.every((k, i) => isDateKey(k) && (i === 0 || addDays(keys[i - 1] as string, 1) === k))
}
