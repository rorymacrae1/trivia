import { useEffect } from 'react'
import { Link } from 'react-router'
import { achievementOf, rarestAchievement } from '@t10/domain'
import type { AchievementsView } from '../data/views/types'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { countOnce } from '../lib/usage'
import { AchievementIcon } from './AchievementIcon'
import styles from './AchievementNews.module.css'
import { Card } from './Card'

type Earned = AchievementsView['earned']

function News({ earned, fresh }: { earned: Earned; fresh: Earned }) {
  // Nothing shown before, and more than one round's worth: the first visit since achievements came out.
  if (fresh.length === earned.length && new Set(fresh.map((e) => e.earnedAt)).size > 1)
    return (
      <p>
        <strong>
          You've already earned {fresh.length} {fresh.length === 1 ? 'achievement' : 'achievements'}
          .
        </strong>{' '}
        We counted the rounds you've played so far. <Link to="/achievements">See them</Link>
      </p>
    )
  const id = rarestAchievement(fresh.map((e) => e.id))
  const named = id && achievementOf(id)
  if (!named) return null
  return (
    <div className={styles.news}>
      <AchievementIcon id={id} earned size={56} />
      <p>
        <strong>Achievement earned: {named.name}.</strong> {named.message}
        {fresh.length > 1 ? (
          <>
            {' '}
            <Link to="/achievements">And {fresh.length - 1} more</Link>
          </>
        ) : null}
      </p>
    </div>
  )
}

/**
 * What the player has earned and not been told about yet (ADR-0045). A line on the page, never a pop-up, and once
 * only. `ready`: false while the score is still building up.
 */
export function AchievementNews({ ready = true }: { ready?: boolean }) {
  const { views } = useApp()
  // A nice-to-have: when it can't be loaded, the results stand without it.
  const earned = useAsync(() => views.achievements(), 'achievements').data?.earned ?? []
  const fresh = earned.filter((e) => !e.seen)
  const shown = ready && fresh.length > 0
  const ids = fresh.map((e) => e.id).join()
  useEffect(() => {
    if (!shown) return
    countOnce({ event: 'achievements', detail: 'shown' })
    void views.achievementsSeen(ids.split(',') as Earned[number]['id'][])
  }, [shown, ids, views])
  return (
    <div role="status">
      {shown ? (
        <Card className={styles.card}>
          <News earned={earned} fresh={fresh} />
        </Card>
      ) : null}
    </div>
  )
}
