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

/** Local calendar date (ADR-0003). The caller supplies the instant; the runtime supplies the time zone. */
export function dateKeyFromInstant(ms: number): string {
  const d = new Date(ms)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(d.getFullYear(), 4)}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Whole calendar days from a to b, independent of DST. */
export function daysBetween(a: string, b: string): number {
  return utcDay(b) - utcDay(a)
}

export function addDays(dateKey: string, days: number): string {
  return toKey(new Date((utcDay(dateKey) + days) * 86_400_000))
}
