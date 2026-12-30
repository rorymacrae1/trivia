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
  /** Upper bound on the no-repeat window, in days (default NO_REPEAT_MAX_DAYS). */
  noRepeatMaxDays?: number
  /** Told about a pool too small for a month without repeats, and about every repeat the window had to allow. */
  warn?: (message: string) => void
}

/** Longest no-repeat window, in days (ADR-0007 §4a). */
export const NO_REPEAT_MAX_DAYS = 60
/** A pool that can't keep its questions out this long gets a warning: it needs more content. */
export const NO_REPEAT_TARGET_DAYS = 30

/**
 * Days a question stays out of the Daily after it is used, for a pool of `poolSize` eligible questions that
 * gives `perDay` of them each day: the longest window that still leaves a full day of unused questions
 * (perDay × (W + 1) ≤ poolSize).
 */
export function noRepeatDays(
  poolSize: number,
  perDay: number,
  max: number = NO_REPEAT_MAX_DAYS,
): number {
  return Math.max(0, Math.min(max, Math.floor(poolSize / perDay) - 1))
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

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

  // ADR-0007 §4a with ADR-0051: each difficulty has its own window, the longest its size allows.
  const eligible = bank.filter((q) =>
    (statuses as readonly string[]).includes(q.verification.approvalStatus),
  )
  const windowOf = (d: Difficulty): number => {
    const size = eligible.filter((q) => q.difficulty === d).length
    const days = noRepeatDays(size, DAILY_ROUND_SIZE, options.noRepeatMaxDays)
    if (options.days > 0 && days < NO_REPEAT_TARGET_DAYS) {
      options.warn?.(
        `${size} eligible questions for ${d}, so a question can return after ${days + 1} days ` +
          `(${DAILY_ROUND_SIZE * (NO_REPEAT_TARGET_DAYS + 1)} needed for ${NO_REPEAT_TARGET_DAYS})`,
      )
    }
    return days
  }
  const windows: Record<Difficulty, number> = {
    easy: windowOf('easy'),
    medium: windowOf('medium'),
    hard: windowOf('hard'),
  }
  // When each question last appeared, from the existing entries (oldest first) and then each new one.
  const lastUsed = new Map<string, string>()
  const remember = (dateKey: string, entry: ScheduleEntry) => {
    for (const d of DIFFICULTIES) for (const ref of entry[d]) lastUsed.set(ref.id, dateKey)
  }
  for (const k of Object.keys(entries).sort()) remember(k, entries[k] as ScheduleEntry)
  /**
   * Questions still inside their window. If that leaves a difficulty less than a round of rested questions
   * (after a rule change, or questions retired), the ones used longest ago are let back in first.
   */
  const resting = (dateKey: string) => {
    const out = new Set<string>()
    for (const d of DIFFICULTIES) {
      const used = eligible
        .filter((q) => q.difficulty === d)
        .map((q) => ({ id: q.id, last: lastUsed.get(q.id) }))
      const held = used
        .filter((u): u is { id: string; last: string } => u.last !== undefined)
        .filter((u) => daysBetween(u.last, dateKey) <= windows[d])
        .sort((x, y) => x.last.localeCompare(y.last) || x.id.localeCompare(y.id))
      const short = Math.max(0, DAILY_ROUND_SIZE - (used.length - held.length))
      for (const u of held.slice(short)) out.add(u.id)
    }
    return out
  }

  for (let i = 0; i < options.days; i++, key = addDays(key, 1)) {
    const exclude = resting(key)
    const ids = selectDailyIds(key, bank, { statuses, exclude })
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
    for (const id of all) {
      const last = lastUsed.get(id)
      const window = windows[(byId.get(id) as Question).difficulty]
      if (last && daysBetween(last, key) <= window) {
        options.warn?.(
          `${key}: ${id} repeats after ${daysBetween(last, key)} days (its rest is ${window} days)`,
        )
      }
    }
    remember(key, entries[key] as ScheduleEntry)
  }
  const next = { ...file, entries }
  assertAppendOnly(file, next)
  return next
}

/**
 * ADR-0007 §4b, prototype only: drops the entries from `from` on and generates the same number of days again
 * with the current bank and rules. Refuses unless `from` is after `options.today` and every dropped entry is a
 * prototype (never imported into production), so no published or playable day can change.
 */
export function regenerateFrom(
  file: DailyScheduleFile,
  bank: readonly Question[],
  from: string,
  options: Omit<ExtendOptions, 'days'>,
): DailyScheduleFile {
  if (!isDateKey(from)) throw new Error(`Invalid date key: ${from}`)
  if (from <= options.today) {
    throw new Error(`Refusing to regenerate ${from}: only days after today (${options.today})`)
  }
  const dropped = Object.keys(file.entries).filter((k) => k >= from)
  const kept = Object.fromEntries(Object.entries(file.entries).filter(([k]) => k < from))
  const notPrototype = dropped.filter((k) => file.entries[k]?.prototype !== true)
  if (notPrototype.length > 0) {
    throw new Error(`Refusing to regenerate non-prototype days: ${notPrototype.join(', ')}`)
  }
  if (dropped.length === 0) return file
  const keys = Object.keys(kept).sort()
  if (keys.at(-1) !== addDays(from, -1) && keys.length > 0) {
    throw new Error(`Refusing to regenerate ${from}: the schedule does not reach the day before it`)
  }
  return extendSchedule({ ...file, entries: kept }, bank, { ...options, days: dropped.length })
}

/** Keys are consecutive London dates, oldest first. */
export function isContiguous(file: DailyScheduleFile): boolean {
  const keys = Object.keys(file.entries).sort()
  return keys.every((k, i) => isDateKey(k) && (i === 0 || addDays(keys[i - 1] as string, 1) === k))
}
