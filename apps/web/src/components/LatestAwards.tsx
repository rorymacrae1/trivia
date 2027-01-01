import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { achievementOf, MEDAL_TIERS, MEDALS } from '@t10/domain'
import type { AchievementsView, MedalView } from '../data/views/types'
import { useApp } from '../hooks/useApp'
import { useAsync } from '../hooks/useAsync'
import { AchievementIcon } from './AchievementIcon'
import { cx } from './cx'
import styles from './LatestAwards.module.css'
import { MedalIcon } from './MedalIcon'
import { MEDAL_TIER_NAMES } from './medalNames'

const tierOf = (m: MedalView) => (m.tier === null ? -1 : MEDAL_TIERS.indexOf(m.tier))

const newestMedal = ({ medals }: AchievementsView) =>
  medals
    .filter((m) => m.tier !== null)
    .toSorted((a, b) => (b.earnedAt ?? 0) - (a.earnedAt ?? 0) || tierOf(b) - tierOf(a))[0]

function Award({
  to,
  icon,
  name,
  detail,
}: {
  to: string
  icon: ReactNode
  name: string | undefined
  detail: string | undefined
}) {
  return (
    <li>
      <Link to={`/achievements#${to}`} className={styles.award}>
        {icon}
        <span className={styles.words}>
          <strong>{name}</strong>
          <span className={styles.detail}>{detail}</span>
        </span>
      </Link>
    </li>
  )
}

/** The newest achievements, then the newest medal, each a link to its place among the rest. */
export function AwardLinks({
  view,
  achievements,
  className,
}: {
  view: AchievementsView
  achievements: number
  className?: string | undefined
}) {
  const medal = newestMedal(view)
  return (
    <ul className={className}>
      {view.earned
        .slice(-achievements)
        .reverse()
        .map(({ id }) => (
          <Award
            key={id}
            to={id}
            icon={<AchievementIcon id={id} earned size={40} />}
            name={achievementOf(id)?.name}
            detail={achievementOf(id)?.how}
          />
        ))}
      {medal?.tier ? (
        <Award
          to={`medal-${medal.id}`}
          icon={<MedalIcon id={medal.id} tier={medal.tier} size={40} />}
          name={MEDALS.find((m) => m.id === medal.id)?.name}
          detail={`${MEDAL_TIER_NAMES[medal.tier]} medal`}
        />
      ) : null}
    </ul>
  )
}

/** For pages about something else. Nothing until the first one is earned. */
export function LatestAwards({
  className,
  heading: Heading = 'h2',
}: {
  className?: string | undefined
  heading?: 'h2' | 'h3'
}) {
  const { views } = useApp()
  // A nice-to-have: when it can't be loaded, the page stands without it.
  const view = useAsync(() => views.achievements(), 'achievements').data
  if (!view || (view.earned.length === 0 && !newestMedal(view))) return null
  return (
    <section className={cx(styles.card, className)} aria-labelledby="latest-awards">
      <Heading id="latest-awards" className={styles.title}>
        Latest achievements
      </Heading>
      <AwardLinks view={view} achievements={2} />
      <Link to="/achievements" className={styles.all}>
        See all <span className="sr-only">achievements</span>
      </Link>
    </section>
  )
}
