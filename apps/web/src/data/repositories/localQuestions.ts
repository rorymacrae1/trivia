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
  private bankPromise: Promise<{
    bank: readonly Question[]
    statuses: readonly VerificationStatus[]
  }> | null = null

  constructor(
    private readonly injected?: readonly Question[],
    private readonly rng: () => number = Math.random,
  ) {}

  /**
   * The seed JSON is a separate chunk of about 2 MB. It is fetched on the first call that
   * needs questions, never at app start: Home and the first paint do not wait for it.
   */
  private load() {
    this.bankPromise ??= import('../seedQuestions').then(
      (s) => ({
        bank: this.injected ?? s.seedQuestions,
        statuses: s.SEED_DAILY_STATUSES,
      }),
      (error: unknown) => {
        // Offline: the next call tries again.
        this.bankPromise = null
        throw error
      },
    )
    return this.bankPromise
  }

  async getDaily(dateKey: string) {
    const { bank, statuses } = await this.load()
    const { dailySchedule } = await import('../dailySchedule')
    return getDaily(dateKey, bank, dailySchedule, { statuses })
  }

  async getQuestions(ids: readonly string[]) {
    const { bank } = await this.load()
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
    const { bank } = await this.load()
    return unlimitedPool(this.eligible(bank), filter).length
  }

  async pickUnlimited(
    filter: UnlimitedFilter,
    exclude: ReadonlySet<string>,
    count: number,
    revisit: readonly string[] = [],
  ) {
    const { bank } = await this.load()
    return selectUnlimited(this.eligible(bank), filter, exclude, count, this.rng, revisit)
  }
}
