import { useState } from 'react'
import { Link } from 'react-router'
import { AchievementIcon } from '../../components/AchievementIcon'
import { Button, LinkButton } from '../../components/Button'
import { CategoryBadge } from '../../components/CategoryIcon'
import { Loading } from '../../components/Loading'
import { cx } from '../../components/cx'
import { Card } from '../../components/Card'
import { DELETED_URL, DeleteProgressDialog } from '../../components/DeleteProgressDialog'
import { EmptyState } from '../../components/EmptyState'
import { LoadFailed } from '../../components/LoadFailed'
import { PercentileTrend } from '../../components/PercentileTrend'
import { InstallCard } from '../../components/InstallCard'
import { RoundHistoryList } from '../../components/RoundHistoryList'
import { SaveProgressCard } from '../../components/SaveProgressCard'
import type { HistoryRow, StatsView } from '../../data/views/types'
import { ACHIEVEMENTS, achievementOf, DIFFICULTIES, durationFor } from '@t10/domain'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useStorageTick, useToday } from '../../hooks/useToday'
import { formatDuration } from '../../lib/format'
import { difficultyLabel } from '../../lib/roundId'
import styles from './Stats.module.css'

const HISTORY_PREVIEW = 10

interface BarRow {
  label: string
  /** A category id, for a row about one. */
  category?: string
  value: number
}

function Bars({ rows, max }: { rows: BarRow[]; max: number }) {
  return (
    <ul className={styles.bars}>
      {rows.map((r) => (
        <li
          key={r.label}
          className={cx(styles.barRow, r.category !== undefined && styles.withBadge)}
        >
          <span className={styles.barLabel}>
            {r.category === undefined ? null : <CategoryBadge id={r.category} />}
            {r.label}
          </span>
          <span className={styles.track} aria-hidden="true">
            <span className={styles.fill} style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className={styles.barValue}>{r.value.toFixed(1)}</span>
        </li>
      ))}
    </ul>
  )
}

export function Stats() {
  useDocumentTitle('Stats · Tengle')
  const app = useApp()
  const today = useToday()
  const tick = useStorageTick()
  const [confirming, setConfirming] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const loaded = useAsync(async () => {
    const [view, cats, percentiles, account, achievements] = await Promise.all([
      app.views.stats(today),
      app.views.categories(),
      app.views.percentiles(),
      app.views.account(),
      // A nice-to-have: the stats stand without them.
      app.views.achievements().catch(() => null),
    ])
    return { view, cats, percentiles, account, achievements }
  }, `${today}|${tick}`)
  const [more, setMore] = useState<{ from: StatsView; rows: HistoryRow[] } | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  if (loaded.error) return <LoadFailed onRetry={loaded.reload} />
  if (!loaded.data) return <Loading />
  const { view, cats, percentiles, account, achievements } = loaded.data
  const { stats, dailiesCompleted: completedDays } = view
  const entries = more?.from === view ? [...view.history, ...more.rows] : view.history

  const showEverything = async () => {
    if (view.historyCursor === null) {
      setShowAll(true)
      return
    }
    setLoadingMore(true)
    try {
      const rows: HistoryRow[] = []
      let cursor: string | null = view.historyCursor
      while (cursor !== null) {
        const page = await app.views.moreHistory(cursor)
        rows.push(...page.rows)
        cursor = page.cursor
      }
      setMore({ from: view, rows })
      setShowAll(true)
    } finally {
      setLoadingMore(false)
    }
  }

  const accountCard = <SaveProgressCard returnTo="stats" className={styles.account} />

  if (stats.rounds === 0) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Stats</h1>
        <EmptyState
          className={styles.empty}
          level="h2"
          title="No rounds yet."
          body="Play a round and your numbers appear here."
          action={
            <LinkButton to="/daily" needsConnection>
              Play today's Daily
            </LinkButton>
          }
        />
        {accountCard}
      </div>
    )
  }

  const timedRounds = DIFFICULTIES.reduce((n, d) => n + stats.byDifficulty[d].rounds, 0)
  const tiles = [
    { label: 'Rounds played', value: String(stats.rounds) },
    { label: 'Average score', value: timedRounds > 0 ? stats.averageScore.toFixed(1) : '–' },
    { label: 'Best round', value: String(stats.bestScore) },
    { label: 'Current streak', value: String(stats.daily.currentStreak) },
    { label: 'Longest streak', value: String(stats.daily.longestStreak) },
    { label: 'Dailies completed', value: String(completedDays) },
  ]
  const byDifficulty = DIFFICULTIES.filter((d) => stats.byDifficulty[d].rounds > 0).map((d) => ({
    label: difficultyLabel(d),
    value: stats.byDifficulty[d].averageScore,
  }))
  const bestCategories = cats
    .flatMap((c) => {
      const s = stats.byCategory[c.id]
      return s ? [{ label: c.label, category: c.id, value: s.averagePoints }] : []
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Stats</h1>

      <dl className={styles.tiles}>
        {tiles.map((t, i) => (
          <Card key={t.label} tone={i === 1 ? 'accent' : 'default'} className={styles.tile}>
            <dt className={styles.tileLabel}>{t.label}</dt>
            <dd className={styles.tileValue}>{t.value}</dd>
          </Card>
        ))}
      </dl>

      {byDifficulty.length > 0 ? (
        <section className={`${styles.section} ${styles.byDiff}`} aria-labelledby="by-diff">
          <h2 id="by-diff" className={styles.h2}>
            Score by difficulty
          </h2>
          <Card>
            <Bars rows={byDifficulty} max={Math.max(1, stats.bestScore)} />
            <p className={styles.axis}>Average points. A full bar would match your best round.</p>
            <ul className={styles.times} aria-label="Average time by difficulty">
              {DIFFICULTIES.filter((d) => stats.byDifficulty[d].rounds > 0).map((d) => (
                <li key={d}>
                  <strong>{difficultyLabel(d)}</strong> {formatDuration(durationFor(d))} clock:{' '}
                  {formatDuration(stats.byDifficulty[d].averageTimeUsedMs)} used,{' '}
                  {formatDuration(stats.byDifficulty[d].averageTimeLeftMs)} left
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}

      {bestCategories.length > 0 ? (
        <section className={`${styles.section} ${styles.bestCats}`} aria-labelledby="best-cats">
          <h2 id="best-cats" className={styles.h2}>
            Best categories
          </h2>
          <Card>
            <Bars rows={bestCategories} max={10} />
            <p className={styles.axis}>Average per question, out of 10</p>
          </Card>
        </section>
      ) : null}

      {percentiles.some((d) => d.beatPercent !== null) ? (
        <section className={`${styles.section} ${styles.trend}`} aria-labelledby="percentiles">
          <h2 id="percentiles" className={styles.h2}>
            How you rank
          </h2>
          <PercentileTrend days={percentiles} />
        </section>
      ) : null}

      {achievements ? (
        <section
          className={`${styles.section} ${styles.achievements}`}
          aria-labelledby="achievements"
        >
          <h2 id="achievements" className={styles.h2}>
            Achievements: {achievements.earned.length} of {ACHIEVEMENTS.length}
          </h2>
          <Card className={styles.latest}>
            {achievements.earned.length === 0 ? (
              <p>Finish a timed round to earn your first achievement.</p>
            ) : (
              <ul className={styles.latestList}>
                {achievements.earned
                  .slice(-3)
                  .reverse()
                  .map(({ id }) => (
                    <li key={id}>
                      <AchievementIcon id={id} earned size={40} />
                      <div className={styles.words}>
                        <strong>{achievementOf(id)?.name}</strong>
                        <span className={styles.how}>{achievementOf(id)?.how}</span>
                      </div>
                    </li>
                  ))}
              </ul>
            )}
            <Link to="/achievements">
              See all <span className="sr-only">achievements</span>
            </Link>
          </Card>
        </section>
      ) : null}

      <section className={`${styles.section} ${styles.history}`} aria-labelledby="history">
        <h2 id="history" className={styles.h2}>
          Round history
        </h2>
        <RoundHistoryList entries={showAll ? entries : entries.slice(0, HISTORY_PREVIEW)} />
        {view.historyTotal > HISTORY_PREVIEW && !showAll ? (
          <Button variant="secondary" onClick={showEverything} disabled={loadingMore}>
            Show all {view.historyTotal} rounds
          </Button>
        ) : null}
      </section>

      {accountCard}
      <InstallCard className={styles.account} />

      <footer className={styles.foot}>
        <p className={styles.note}>
          {view.scope === 'device'
            ? 'Stats live on this device only.'
            : account.kind === 'registered'
              ? 'Stats are kept with your account.'
              : 'Stats are kept with your guest account in this browser.'}
        </p>
        <Button variant="ghost" onClick={() => setConfirming(true)}>
          Reset stats
        </Button>
      </footer>

      <DeleteProgressDialog
        open={confirming}
        title="Reset all stats?"
        action="Reset everything"
        kept={
          view.scope === 'device' ? 'device' : account.kind === 'registered' ? 'account' : 'guest'
        }
        onClose={() => setConfirming(false)}
        onDeleted={() => {
          // The header still shows the deleted account, so load afresh.
          if (view.scope !== 'device') return window.location.assign(DELETED_URL)
          setConfirming(false)
          loaded.reload()
        }}
      />
    </div>
  )
}
