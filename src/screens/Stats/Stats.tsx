import { useState } from 'react'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { RoundHistoryList } from '../../components/RoundHistoryList'
import { categories, DIFFICULTIES } from '../../data/categories'
import { buildRoundHistory, computeStats, durationFor } from '../../domain'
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
  value: number
}

function Bars({ rows, max }: { rows: BarRow[]; max: number }) {
  return (
    <ul className={styles.bars}>
      {rows.map((r) => (
        <li key={r.label} className={styles.barRow}>
          <span className={styles.barLabel}>{r.label}</span>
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
  useDocumentTitle('Stats · Top 10 Trivia')
  const app = useApp()
  const today = useToday()
  const tick = useStorageTick()
  const [confirming, setConfirming] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const loaded = useAsync(async () => {
    const history = await app.progress.getHistory()
    const ids = [...new Set(history.flatMap((r) => r.questionIds))]
    const questions = await app.questions.getQuestions(ids)
    const category = new Map(questions.map((q) => [q.id, q.categoryId]))
    const daily = await app.progress.getAllDaily()
    const completedDays = Object.values(daily).filter((d) => DIFFICULTIES.every((k) => d[k])).length
    const playedDays = Object.keys(daily).filter((k) => DIFFICULTIES.some((d) => daily[k]?.[d]))
    return {
      stats: computeStats(history, today, (id) => category.get(id), playedDays),
      completedDays,
      entries: buildRoundHistory(history, daily),
    }
  }, `${today}|${tick}`)

  if (!loaded.data) return null
  const { stats, completedDays, entries } = loaded.data

  if (stats.rounds === 0) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Stats</h1>
        <EmptyState
          level="h2"
          title="No rounds yet."
          body="Play a round and your numbers appear here."
          action={<LinkButton to="/daily">Play today's Daily</LinkButton>}
        />
      </div>
    )
  }

  const timedRounds = DIFFICULTIES.reduce((n, d) => n + stats.byDifficulty[d].rounds, 0)
  const tiles = [
    { label: 'Rounds played', value: String(stats.rounds) },
    { label: 'Average score', value: timedRounds > 0 ? stats.averageScore.toFixed(1) : '–' },
    { label: 'Best round', value: `${stats.bestScore} / 60` },
    { label: 'Current streak', value: String(stats.daily.currentStreak) },
    { label: 'Longest streak', value: String(stats.daily.longestStreak) },
    { label: 'Dailies completed', value: String(completedDays) },
  ]
  const byDifficulty = DIFFICULTIES.filter((d) => stats.byDifficulty[d].rounds > 0).map((d) => ({
    label: difficultyLabel(d),
    value: stats.byDifficulty[d].averageScore,
  }))
  const bestCategories = categories
    .flatMap((c) => {
      const s = stats.byCategory[c.id]
      return s ? [{ label: c.label, value: s.averagePoints }] : []
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 3)

  const reset = async () => {
    await app.progress.resetProgress()
    setConfirming(false)
    loaded.reload()
  }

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
        <section className={styles.section} aria-labelledby="by-diff">
          <h2 id="by-diff" className={styles.h2}>
            Score by difficulty
          </h2>
          <Card>
            <Bars rows={byDifficulty} max={60} />
            <p className={styles.axis}>Average, out of 60</p>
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
        <section className={styles.section} aria-labelledby="best-cats">
          <h2 id="best-cats" className={styles.h2}>
            Best categories
          </h2>
          <Card>
            <Bars rows={bestCategories} max={10} />
            <p className={styles.axis}>Average per question, out of 10</p>
          </Card>
        </section>
      ) : null}

      <section className={styles.section} aria-labelledby="history">
        <h2 id="history" className={styles.h2}>
          Round history
        </h2>
        <RoundHistoryList entries={showAll ? entries : entries.slice(0, HISTORY_PREVIEW)} />
        {entries.length > HISTORY_PREVIEW && !showAll ? (
          <Button variant="secondary" onClick={() => setShowAll(true)}>
            Show all {entries.length} rounds
          </Button>
        ) : null}
      </section>

      <footer className={styles.foot}>
        <p className={styles.note}>Stats live on this device only.</p>
        <Button variant="ghost" onClick={() => setConfirming(true)}>
          Reset stats
        </Button>
      </footer>

      <Dialog open={confirming} onClose={() => setConfirming(false)} titleId="reset-title">
        <h2 id="reset-title" className={styles.h2}>
          Reset all stats?
        </h2>
        <p className={styles.dialogBody}>
          This clears your history and streak on this device. It can't be undone.
        </p>
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={reset}>
            Reset everything
          </Button>
        </div>
      </Dialog>
    </div>
  )
}
