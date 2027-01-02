import { daysBetween, isDateKey, type Challenge, type RoundResult } from '@t10/domain'
import { readKey, removeKey, writeKey } from '../../storage'
import {
  activeSchema,
  challengeSchema,
  dailySchema,
  flameLitSchema,
  historySchema,
  importedSchema,
  installDismissedSchema,
  reminderDismissedSchema,
  leagueInviteSchema,
  leaguePlaceSchema,
  seenSchema,
  settingsSchema,
} from '../../storage/schemas'
import type { DailyProgress, ImportMark, LeaguePlace, ProgressRepository, Settings } from './types'

const HISTORY_CAP = 500
const DAILY_RETENTION_DAYS = 400

const defaultSettings: Settings = {
  hasSeenHowTo: false,
  lastUnlimited: null,
  reminderHour: null,
  cues: false,
}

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

  async getResult(roundId: string, startedAt: number) {
    const history = readKey('history', historySchema, [])
    return history.find((r) => r.roundId === roundId && r.startedAt === startedAt) ?? null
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

  async getLocalResults() {
    const all = [
      ...(await this.getHistory()),
      ...Object.values(await this.getAllDaily()).flatMap((d) => Object.values(d)),
    ]
    const byRef = new Map<string, RoundResult>()
    for (const r of all) if (r) byRef.set(`${r.roundId}@${r.startedAt}`, r)
    return [...byRef.values()].sort((a, b) => a.startedAt - b.startedAt)
  }

  async getImportMark() {
    return readKey('imported', importedSchema, null)
  }

  async saveImportMark(mark: ImportMark) {
    writeKey('imported', mark)
  }

  async getInstallDismissedAt() {
    return readKey('install-dismissed', installDismissedSchema, null)
  }

  async saveInstallDismissedAt(at: number) {
    writeKey('install-dismissed', at)
  }

  async getReminderDismissedAt() {
    return readKey('reminder-dismissed', reminderDismissedSchema, null)
  }

  async saveReminderDismissedAt(at: number) {
    writeKey('reminder-dismissed', at)
  }

  async getFlameLitOn() {
    return readKey('flame-lit', flameLitSchema, null)
  }

  async saveFlameLitOn(dateKey: string) {
    writeKey('flame-lit', dateKey)
  }

  async getChallenge(): Promise<Challenge | null> {
    return readKey('challenge', challengeSchema, null)
  }

  async saveChallenge(challenge: Challenge) {
    writeKey('challenge', challenge)
  }

  async getLeaguePlace() {
    return readKey('league-place', leaguePlaceSchema, null)
  }

  async saveLeaguePlace(place: LeaguePlace) {
    writeKey('league-place', place)
  }

  async clearLeaguePlace() {
    removeKey('league-place')
  }

  async getLeagueInvite() {
    return readKey('league-invite', leagueInviteSchema, null)
  }

  async saveLeagueInvite(code: string | null) {
    if (code === null) removeKey('league-invite')
    else writeKey('league-invite', code)
  }

  async resetProgress() {
    removeKey('history')
    removeKey('daily')
    removeKey('seen')
    removeKey('challenge')
  }
}
