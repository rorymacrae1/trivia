import {
  daysBetween,
  getDaily,
  isDateKey,
  shuffled,
  type Question,
  type RoundResult,
  type VerificationStatus,
} from '../../domain'
import { readKey, removeKey, writeKey } from '../../storage'
import type {
  DailyProgress,
  ProgressRepository,
  QuestionRepository,
  Settings,
  UnlimitedFilter,
} from './types'

const HISTORY_CAP = 500
const DAILY_RETENTION_DAYS = 400

// zod lives in its own chunk, fetched on first storage read.
const loadSchemas = () => import('../../storage/schemas')

export class LocalQuestionRepository implements QuestionRepository {
  private readonly bankPromise: Promise<{
    bank: readonly Question[]
    statuses: readonly VerificationStatus[]
  }>

  constructor(
    bank?: readonly Question[],
    private readonly rng: () => number = Math.random,
  ) {
    // The seed JSON is a separate chunk, fetched on first use.
    this.bankPromise = import('../seedQuestions').then((s) => ({
      bank: bank ?? s.seedQuestions,
      statuses: s.SEED_DAILY_STATUSES,
    }))
  }

  async getDaily(dateKey: string) {
    const { bank, statuses } = await this.bankPromise
    const { dailySchedule } = await import('../dailySchedule')
    return getDaily(dateKey, bank, dailySchedule, { statuses })
  }

  async getQuestions(ids: readonly string[]) {
    const { bank } = await this.bankPromise
    const byId = new Map(bank.map((q) => [q.id, q]))
    return ids.flatMap((id) => {
      const q = byId.get(id)
      return q ? [q] : []
    })
  }

  private pool(bank: readonly Question[], filter: UnlimitedFilter) {
    const categories = new Set(filter.categories)
    return bank.filter(
      (q) =>
        q.verification.approvalStatus !== 'retired' &&
        categories.has(q.categoryId) &&
        (filter.difficulty === 'mixed' || q.difficulty === filter.difficulty),
    )
  }

  async countUnlimited(filter: UnlimitedFilter) {
    const { bank } = await this.bankPromise
    return this.pool(bank, filter).length
  }

  async pickUnlimited(filter: UnlimitedFilter, exclude: ReadonlySet<string>, count: number) {
    const { bank } = await this.bankPromise
    const pool = shuffled(this.pool(bank, filter), this.rng)
    const fresh = pool.filter((q) => !exclude.has(q.id))
    const used = pool.filter((q) => exclude.has(q.id))
    return [...fresh, ...used].slice(0, count)
  }
}

const defaultSettings: Settings = { hasSeenHowTo: false, lastUnlimited: null }

export class LocalProgressRepository implements ProgressRepository {
  async loadActive() {
    const { activeSchema } = await loadSchemas()
    return readKey('active-round', activeSchema, null)
  }

  async saveActive(snapshot: Parameters<ProgressRepository['saveActive']>[0]) {
    writeKey('active-round', snapshot)
  }

  async clearActive() {
    removeKey('active-round')
  }

  async recordResult(result: RoundResult) {
    const { dailySchema, historySchema } = await loadSchemas()
    const history = readKey('history', historySchema, [])
    // The same round can be finalised twice (StrictMode, two tabs); keep one copy.
    if (history.some((r) => r.roundId === result.roundId && r.startedAt === result.startedAt)) {
      removeKey('active-round')
      return
    }
    writeKey('history', [...history, result].slice(-HISTORY_CAP))

    if (result.mode === 'daily' && result.dateKey && result.difficulty !== 'mixed') {
      const daily = readKey('daily', dailySchema, {})
      const day = daily[result.dateKey] ?? {}
      if (!day[result.difficulty]) day[result.difficulty] = result
      daily[result.dateKey] = day
      for (const key of Object.keys(daily)) {
        if (isDateKey(key) && isDateKey(result.dateKey)) {
          if (daysBetween(key, result.dateKey) > DAILY_RETENTION_DAYS) delete daily[key]
        }
      }
      writeKey('daily', daily)
    }
    removeKey('active-round')
  }

  async getDaily(dateKey: string): Promise<DailyProgress> {
    const { dailySchema } = await loadSchemas()
    return readKey('daily', dailySchema, {})[dateKey] ?? {}
  }

  async getAllDaily() {
    const { dailySchema } = await loadSchemas()
    return readKey('daily', dailySchema, {})
  }

  async getHistory() {
    const { historySchema } = await loadSchemas()
    return readKey('history', historySchema, [])
  }

  async getLatestResult(roundId: string) {
    const { historySchema } = await loadSchemas()
    const history = readKey('history', historySchema, [])
    return history.findLast((r) => r.roundId === roundId) ?? null
  }

  async getResult(roundId: string, startedAt: number) {
    const { historySchema } = await loadSchemas()
    const history = readKey('history', historySchema, [])
    return history.find((r) => r.roundId === roundId && r.startedAt === startedAt) ?? null
  }

  async loadSeen() {
    const { seenSchema } = await loadSchemas()
    return readKey('seen', seenSchema, [])
  }

  async addSeen(ids: readonly string[]) {
    const { seenSchema } = await loadSchemas()
    const seen = new Set(readKey('seen', seenSchema, []))
    ids.forEach((id) => seen.add(id))
    writeKey('seen', [...seen])
  }

  async loadSettings() {
    const { settingsSchema } = await loadSchemas()
    return readKey('settings', settingsSchema, defaultSettings)
  }

  async saveSettings(settings: Settings) {
    writeKey('settings', settings)
  }

  async resetProgress() {
    removeKey('history')
    removeKey('daily')
    removeKey('seen')
  }
}
