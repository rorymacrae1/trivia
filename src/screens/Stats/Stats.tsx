import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { mockStats } from '../../mocks'
import styles from './Stats.module.css'

const tiles = [
  { label: 'Rounds played', value: String(mockStats.roundsPlayed) },
  { label: 'Average score', value: mockStats.averageScore },
  { label: 'Best round', value: mockStats.bestRound },
  { label: 'Current streak', value: String(mockStats.currentStreak) },
  { label: 'Longest streak', value: String(mockStats.longestStreak) },
  { label: 'Dailies completed', value: String(mockStats.dailiesCompleted) },
]

function Bars({ rows }: { rows: Array<{ label: string; average: number }> }) {
  return (
    <ul className={styles.bars}>
      {rows.map((r) => (
        <li key={r.label} className={styles.barRow}>
          <span className={styles.barLabel}>{r.label}</span>
          <span className={styles.track} aria-hidden="true">
            <span className={styles.fill} style={{ width: `${(r.average / 60) * 100}%` }} />
          </span>
          <span className={styles.barValue}>{r.average.toFixed(1)}</span>
        </li>
      ))}
    </ul>
  )
}

export function Stats() {
  useDocumentTitle('Stats · Top 10 Trivia')
  const [params] = useSearchParams()
  const empty = params.get('state') === 'empty'
  const [confirming, setConfirming] = useState(false)

  if (empty) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>Stats</h1>
        <EmptyHeading />
      </div>
    )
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

      <section className={styles.section} aria-labelledby="by-diff">
        <h2 id="by-diff" className={styles.h2}>
          Score by difficulty
        </h2>
        <Card>
          <Bars rows={mockStats.byDifficulty} />
          <p className={styles.axis}>Average, out of 60</p>
        </Card>
      </section>

      <section className={styles.section} aria-labelledby="best-cats">
        <h2 id="best-cats" className={styles.h2}>
          Best categories
        </h2>
        <Card>
          <Bars rows={mockStats.bestCategories} />
        </Card>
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
          <Button variant="danger" onClick={() => setConfirming(false)}>
            Reset everything
          </Button>
        </div>
      </Dialog>
    </div>
  )
}

function EmptyHeading() {
  return (
    <EmptyState
      level="h2"
      title="No rounds yet."
      body="Play a round and your numbers appear here."
      action={<LinkButton to="/daily">Play today's Daily</LinkButton>}
    />
  )
}
