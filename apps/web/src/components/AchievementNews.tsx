import { useEffect } from 'react'
import { Link } from 'react-router'
import { achievementOf, MEDAL_TIERS, MEDALS, rarestAchievement } from '@t10/domain'
import type { AchievementsView, MedalView } from '../data/views/types'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { countOnce } from '../lib/usage'
import { AchievementIcon } from './AchievementIcon'
import styles from './AchievementNews.module.css'
import { Card } from './Card'
import { MedalIcon } from './MedalIcon'
import { MEDAL_TIER_NAMES, medalCount } from './medalNames'

type Earned = AchievementsView['earned']

const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const height = (m: MedalView) => (m.tier === null ? -1 : MEDAL_TIERS.indexOf(m.tier))

function News({ earned, fresh, medals }: { earned: Earned; fresh: Earned; medals: MedalView[] }) {
  // Nothing shown before, and more than one round's worth: the first visit since achievements came out.
  if (fresh.length === earned.length && new Set(fresh.map((e) => e.earnedAt)).size > 1)
    return (
      <p>
        <strong>
          You've already earned {many(fresh.length, 'achievement')}
          {medals.length > 0 ? ` and ${many(medals.length, 'medal')}` : ''}.
        </strong>{' '}
        We counted the rounds you've played so far. <Link to="/achievements">See them</Link>
      </p>
    )
  const more = fresh.length + medals.length - 1
  const rest =
    more > 0 ? (
      <>
        {' '}
        <Link to="/achievements">And {more} more</Link>
      </>
    ) : null
  const id = rarestAchievement(fresh.map((e) => e.id))
  const named = id && achievementOf(id)
  if (named)
    return (
      <div className={styles.news}>
        <AchievementIcon id={id} earned size={56} />
        <p>
          <strong>Achievement earned: {named.name}.</strong> {named.message}
          {rest}
        </p>
      </div>
    )
  const best = medals.toSorted((a, b) => height(b) - height(a))[0]
  const medal = MEDALS.find((m) => m.id === best?.id)
  if (!best?.tier || !medal) return null
  return (
    <div className={styles.news}>
      <MedalIcon id={best.id} tier={best.tier} size={56} />
      <p>
        <strong>
          {MEDAL_TIER_NAMES[best.tier]} medal earned: {medal.name}.
        </strong>{' '}
        {medalCount(medal, best.count)} so far.
        {rest}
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
  const view = useAsync(() => views.achievements(), 'achievements').data
  const earned = view?.earned ?? []
  const fresh = earned.filter((e) => !e.seen)
  const medals = (view?.medals ?? []).filter((m) => m.fresh.length > 0)
  const ids = [...fresh.map((e) => e.id), ...medals.flatMap((m) => m.fresh)].join()
  const shown = ready && ids !== ''
  useEffect(() => {
    if (!shown) return
    countOnce({ event: 'achievements', detail: 'shown' })
    void views.achievementsSeen(ids.split(','))
  }, [shown, ids, views])
  return (
    <div role="status">
      {shown ? (
        <Card className={styles.card}>
          <News earned={earned} fresh={fresh} medals={medals} />
        </Card>
      ) : null}
    </div>
  )
}
