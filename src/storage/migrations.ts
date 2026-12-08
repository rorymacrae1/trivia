// Pure v1 -> v2 migrations (ADR-0006). Input is untrusted, so shapes are probed, then zod validates.
type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const kindOf = (rec: unknown) => (isObj(rec) && isObj(rec.result) ? rec.result.kind : undefined)

/** v1 timed rounds were always 60 s. */
const LEGACY_DURATION_MS = 60_000

function recordV1toV2(rec: unknown): unknown {
  if (!isObj(rec)) return rec
  return { ...rec, skips: kindOf(rec) === 'skipped' ? 1 : 0 }
}

export function resultV1toV2(result: unknown): unknown {
  if (!isObj(result)) return result
  return {
    ...result,
    durationMs: result.timing === 'timed' ? LEGACY_DURATION_MS : null,
    records: list(result.records).map(recordV1toV2),
  }
}

export function activeRoundV1toV2(data: unknown): unknown {
  if (data === null) return null
  if (!isObj(data)) return data
  const rest = Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'records'))
  const records = list(data.records)
  const ids = list(data.questionIds)
  const slots = ids.map((_, i) => {
    const rec = records[i]
    const kind = kindOf(rec)
    if (rec === undefined || kind === 'unanswered') {
      return { status: 'unanswered', skips: 0, lastSkipAtMs: null, record: null }
    }
    if (kind === 'skipped') {
      const atMs = isObj(rec) && typeof rec.atMs === 'number' ? rec.atMs : null
      return { status: 'skipped', skips: 1, lastSkipAtMs: atMs, record: null }
    }
    return { status: 'answered', skips: 0, lastSkipAtMs: null, record: recordV1toV2(rec) }
  })
  const frontier = slots.findIndex((s) => s.status === 'unanswered')
  const firstSkipped = slots.findIndex((s) => s.status === 'skipped')
  const current = frontier >= 0 ? frontier : Math.max(0, firstSkipped)
  const { startedAt, endsAt } = data
  const durationMs =
    typeof endsAt === 'number' && typeof startedAt === 'number' ? endsAt - startedAt : null
  return { ...rest, durationMs, slots, current }
}

export function dailyV1toV2(data: unknown): unknown {
  if (!isObj(data)) return data
  return Object.fromEntries(
    Object.entries(data).map(([day, byDifficulty]) => [
      day,
      isObj(byDifficulty)
        ? Object.fromEntries(Object.entries(byDifficulty).map(([d, r]) => [d, resultV1toV2(r)]))
        : byDifficulty,
    ]),
  )
}

export const historyV1toV2 = (data: unknown): unknown =>
  Array.isArray(data) ? data.map(resultV1toV2) : data

/** Per-key envelope versions. Keys not listed are at v1. */
export const KEY_VERSIONS: Record<string, number> = {
  'active-round': 2,
  history: 2,
  daily: 2,
}

export const KEY_MIGRATIONS: Record<string, Record<number, (data: unknown) => unknown>> = {
  'active-round': { 1: activeRoundV1toV2 },
  history: { 1: historyV1toV2 },
  daily: { 1: dailyV1toV2 },
}
