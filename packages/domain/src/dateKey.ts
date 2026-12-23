const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/

function utcDay(dateKey: string): number {
  const m = DATE_KEY.exec(dateKey)
  if (!m) throw new Error(`Invalid date key: ${dateKey}`)
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const ms = Date.UTC(y, mo - 1, d)
  if (toKey(new Date(ms)) !== dateKey) throw new Error(`Invalid date key: ${dateKey}`)
  return Math.round(ms / 86_400_000)
}

function toKey(utc: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(utc.getUTCFullYear(), 4)}-${p(utc.getUTCMonth() + 1)}-${p(utc.getUTCDate())}`
}

export function isDateKey(value: string): boolean {
  try {
    utcDay(value)
    return true
  } catch {
    return false
  }
}

export const DAILY_TIME_ZONE = 'Europe/London'

const londonParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: DAILY_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Europe/London calendar date of an instant (ADR-0007). The device time zone is ignored. */
export function dailyKeyFromInstant(ms: number): string {
  const parts = Object.fromEntries(
    londonParts.formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

const londonHour = new Intl.DateTimeFormat('en-GB', {
  timeZone: DAILY_TIME_ZONE,
  hour: '2-digit',
  hourCycle: 'h23',
})

/** Europe/London hour (0–23) of an instant: when a Daily reminder is due (ADR-0028). */
export function londonHourOf(ms: number): number {
  return Number(londonHour.format(new Date(ms)))
}

/** Epoch ms of the next London midnight strictly after `ms`. */
export function nextDailyResetAt(ms: number): number {
  const nextDay = utcDay(addDays(dailyKeyFromInstant(ms), 1))
  const nextKey = toKey(new Date(nextDay * 86_400_000))
  const midnightUtc = nextDay * 86_400_000
  // London midnight is 00:00 UTC (GMT) or 23:00 UTC the day before (BST).
  const bst = midnightUtc - 3_600_000
  return dailyKeyFromInstant(bst) === nextKey ? bst : midnightUtc
}

/** Whole calendar days from a to b, independent of DST. */
export function daysBetween(a: string, b: string): number {
  return utcDay(b) - utcDay(a)
}

export function addDays(dateKey: string, days: number): string {
  return toKey(new Date((utcDay(dateKey) + days) * 86_400_000))
}
