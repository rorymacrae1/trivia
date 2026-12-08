import {
  daysBetween,
  getDaily,
  isDateKey,
  shuffled,
  type Question,
  type RoundResult,
} from '../../domain'
import { readKey, removeKey, writeKey } from '../../storage'
import {
  activeSchema,
  dailySchema,
  historySchema,
  seenSchema,
  settingsSchema,
} from '../../storage/schemas'
import { SEED_DAILY_STATUSES, seedQuestions } from '../seedQuestions'
import type {
  DailyProgress,
  ProgressRepository,
  QuestionRepository,
  Settings,
  UnlimitedFilter,
} from './types'

const HISTORY_CAP = 500
const DAILY_RETENTION_DAYS = 400

export class LocalQuestionRepository implements QuestionRepository {
  constructor(
    private readonly bank: readonly Question[] = seedQuestions,
    private readonly rng: () => number = Math.random,
  ) {}

  async getDaily(dateKey: string) {
    return getDaily(dateKey, this.bank, {}, { statuses: SEED_DAILY_STATUSES })
  }

  async getQuestions(ids: readonly string[]) {
    const byId = new Map(this.bank.map((q) => [q.id, q]))
    return ids.flatMap((id) => {
      const q = byId.get(id)
      return q ? [q] : []
    })
  }

  private pool(filter: UnlimitedFilter) {
    const categories = new Set(filter.categories)
    return this.bank.filter(
      (q) =>
        q.verification.status !== 'retired' &&
        categories.has(q.categoryId) &&
        (filter.difficulty === 'mixed' || q.difficulty === filter.difficulty),
    )
  }

  async countUnlimited(filter: UnlimitedFilter) {
    return this.pool(filter).length
  }

  async pickUnlimited(filter: UnlimitedFilter, exclude: ReadonlySet<string>, count: number) {
    const pool = shuffled(this.pool(filter), this.rng)
    const fresh = pool.filter((q) => !exclude.has(q.id))
    const used = pool.filter((q) => exclude.has(q.id))
    return [...fresh, ...used].slice(0, count)
  }
}

const defaultSettings: Settings = { hasSeenHowTo: false, lastUnlimited: null }

export class LocalProgressRepository implements ProgressRepository {
  async loadActive() {
    return readKey('active-round', activeSchema, null)
  }

  async saveActive(snapshot: Parameters<ProgressRepository['saveActive']>[0]) {
    writeKey('active-round', snapshot)
  }

  async clearActive() {
    removeKey('active-round')
  }

  async recordResult(result: RoundResult) {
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
    return readKey('daily', dailySchema, {})[dateKey] ?? {}
  }

  async getAllDaily() {
    return readKey('daily', dailySchema, {})
  }

  async getHistory() {
    return readKey('history', historySchema, [])
  }

  async getLatestResult(roundId: string) {
    const history = readKey('history', historySchema, [])
    return history.findLast((r) => r.roundId === roundId) ?? null
  }

  async loadSeen() {
    return readKey('seen', seenSchema, [])
  }

  async addSeen(ids: readonly string[]) {
    const seen = new Set(readKey('seen', seenSchema, []))
    ids.forEach((id) => seen.add(id))
    writeKey('seen', [...seen])
  }

  async loadSettings() {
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
