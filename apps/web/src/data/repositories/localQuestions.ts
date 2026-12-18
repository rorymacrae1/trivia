import {
  getDaily,
  selectUnlimited,
  unlimitedPool,
  type Question,
  type VerificationStatus,
} from '@t10/domain'
import type { QuestionRepository, UnlimitedFilter } from './types'

/** The prototype's bundled questions (local data source only: never in the API-mode bundle). */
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

  private eligible(bank: readonly Question[]) {
    return bank.filter((q) => q.verification.approvalStatus !== 'retired')
  }

  async countUnlimited(filter: UnlimitedFilter) {
    const { bank } = await this.bankPromise
    return unlimitedPool(this.eligible(bank), filter).length
  }

  async pickUnlimited(filter: UnlimitedFilter, exclude: ReadonlySet<string>, count: number) {
    const { bank } = await this.bankPromise
    return selectUnlimited(this.eligible(bank), filter, exclude, count, this.rng)
  }
}
