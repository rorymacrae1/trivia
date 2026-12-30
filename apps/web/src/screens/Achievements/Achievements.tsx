import { useEffect } from 'react'
import {
  ACHIEVEMENTS,
  dailyKeyFromInstant,
  type Achievement,
  type AchievementId,
} from '@t10/domain'
import { AchievementIcon } from '../../components/AchievementIcon'
import { Card } from '../../components/Card'
import { cx } from '../../components/cx'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { SaveProgressCard } from '../../components/SaveProgressCard'
import type { AchievementsView } from '../../data/views/types'
import { useAccount } from '../../hooks/useAccount'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatDate } from '../../lib/format'
import { countOnce } from '../../lib/usage'
import { NotFound } from '../NotFound/NotFound'
import styles from './Achievements.module.css'

const GROUPS: readonly { id: Achievement['group']; label: string }[] = [
  { id: 'start', label: 'Getting going' },
  { id: 'answers', label: 'Great answers' },
  { id: 'rounds', label: 'Great rounds' },
  { id: 'days', label: 'Turning up' },
  { id: 'distance', label: 'Going the distance' },
]

/** What each total counts. One without a word here shows no progress. */
const UNITS: Partial<Record<AchievementId, string>> = {
  'branching-out': 'categories',
  'all-rounder': 'categories',
  'all-ten-strands': 'places',
  'hundred-up': 'answers',
  'thousand-club': 'answers',
  'high-five': 'days',
  regular: 'days',
  'old-hand': 'days',
  'the-centurion': 'rounds',
  'tengle-veteran': 'rounds',
  'tengle-immortal': 'rounds',
}

function Item({ achievement, view }: { achievement: Achievement; view: AchievementsView }) {
  const { id, name, how } = achievement
  const earned = view.earned.find((e) => e.id === id)
  const so = view.progress[id]
  const unit = UNITS[id]
  return (
    <li>
      <Card className={cx(styles.item, earned && styles.earned)}>
        <AchievementIcon id={id} earned={earned !== undefined} />
        <div className={styles.words}>
          <h3 className={styles.name}>{name}</h3>
          <p className={styles.how}>{how}</p>
          {earned ? (
            <p className={styles.date}>Earned {formatDate(dailyKeyFromInstant(earned.earnedAt))}</p>
          ) : so && so.current > 0 && unit ? (
            <p className={styles.so}>
              {so.current.toLocaleString('en-GB')} of {so.target.toLocaleString('en-GB')} {unit}
            </p>
          ) : null}
        </div>
      </Card>
    </li>
  )
}

export function Achievements() {
  useDocumentTitle('Achievements · Tengle')
  const { views } = useApp()
  const { account } = useAccount()
  const loaded = useAsync(() => views.achievements(), 'achievements')
  const view = loaded.data
  const fresh = (view?.earned ?? [])
    .filter((e) => !e.seen)
    .map((e) => e.id)
    .join()
  useEffect(() => {
    if (!view) return
    countOnce({ event: 'achievements', detail: 'opened' })
    if (fresh) void views.achievementsSeen(fresh.split(',') as AchievementId[])
  }, [view, fresh, views])

  if (loaded.error) return <LoadFailed onRetry={loaded.reload} />
  if (view === undefined) return <Loading />
  if (view === null) return <NotFound />
  return (
    <div className={styles.page}>
      <header>
        <h1 className={styles.title}>Achievements</h1>
        <p className={styles.count}>
          {view.earned.length} of {ACHIEVEMENTS.length} earned
        </p>
        <p className={styles.how}>Relaxed rounds don't count towards these.</p>
      </header>
      {GROUPS.map((g) => (
        <section key={g.id} className={styles.group} aria-labelledby={`group-${g.id}`}>
          <h2 id={`group-${g.id}`} className={styles.h2}>
            {g.label}
          </h2>
          <ul className={styles.items}>
            {ACHIEVEMENTS.filter((a) => a.group === g.id).map((a) => (
              <Item key={a.id} achievement={a} view={view} />
            ))}
          </ul>
        </section>
      ))}
      {account?.kind === 'guest' && view.earned.length > 0 ? (
        <SaveProgressCard
          returnTo="stats"
          title="Keep your achievements"
          body="These are kept in this browser. Sign in to keep them on any device."
        />
      ) : null}
    </div>
  )
}
