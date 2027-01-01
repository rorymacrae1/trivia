import { useEffect } from 'react'
import { Link, useLocation } from 'react-router'
import {
  ACHIEVEMENTS,
  dailyKeyFromInstant,
  MEDALS,
  nextMedalTier,
  type Achievement,
  type AchievementId,
} from '@t10/domain'
import { AchievementIcon } from '../../components/AchievementIcon'
import { Card } from '../../components/Card'
import { cx } from '../../components/cx'
import { MedalIcon } from '../../components/MedalIcon'
import { MEDAL_TIER_NAMES, medalCount } from '../../components/medalNames'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { SaveProgressCard } from '../../components/SaveProgressCard'
import type { AchievementsView, MedalView } from '../../data/views/types'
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
  { id: 'league', label: 'In the league' },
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

/** They need a league to move up to, and there may be only Bronze (ADR-0049). */
const NEEDS_TIERS: ReadonlySet<AchievementId> = new Set([
  'rising-star',
  'comeback',
  'tengle-champion',
])

function Item({ achievement, view }: { achievement: Achievement; view: AchievementsView }) {
  const { features } = useAccount()
  const { id, name, how } = achievement
  const earned = view.earned.find((e) => e.id === id)
  const so = view.progress[id]
  const unit = UNITS[id]
  return (
    <li id={id} tabIndex={-1}>
      <Card className={cx(styles.item, earned && styles.earned)}>
        <AchievementIcon id={id} earned={earned !== undefined} />
        <div className={styles.words}>
          <h3 className={styles.name}>{name}</h3>
          <p className={styles.how}>{how}</p>
          {earned ? (
            <p className={styles.date}>Earned {formatDate(dailyKeyFromInstant(earned.earnedAt))}</p>
          ) : NEEDS_TIERS.has(id) && !features?.leagueTiers ? (
            <p className={styles.so}>Opens when there are more leagues</p>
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

function MedalItem({ got }: { got: MedalView }) {
  const medal = MEDALS.find((m) => m.id === got.id)
  if (!medal) return null
  const next = nextMedalTier(medal, got.tier)
  return (
    <li id={`medal-${got.id}`} tabIndex={-1}>
      <Card className={cx(styles.item, got.tier !== null && styles.earned)}>
        <MedalIcon id={got.id} tier={got.tier} />
        <div className={styles.words}>
          <h3 className={styles.name}>{medal.name}</h3>
          <p className={styles.how}>{medal.how}</p>
          {got.tier ? <p className={styles.date}>{MEDAL_TIER_NAMES[got.tier]} medal</p> : null}
          <p className={styles.so}>
            {medalCount(medal, got.count)}
            {next
              ? ` · ${next.target.toLocaleString('en-GB')} for ${MEDAL_TIER_NAMES[next.tier]}`
              : ''}
          </p>
        </div>
      </Card>
    </li>
  )
}

export function Achievements() {
  useDocumentTitle('Achievements · Tengle')
  const { views } = useApp()
  const { account, features } = useAccount()
  const loaded = useAsync(() => views.achievements(), 'achievements')
  const view = loaded.data
  const fresh = [
    ...(view?.earned ?? []).filter((e) => !e.seen).map((e) => e.id),
    ...(view?.medals ?? []).flatMap((m) => m.fresh),
  ].join()
  useEffect(() => {
    if (!view) return
    countOnce({ event: 'achievements', detail: 'opened' })
    if (fresh) void views.achievementsSeen(fresh.split(','))
  }, [view, fresh, views])

  // A link to one of them (`LatestAwards`) leads to its place, which isn't there until the list has loaded.
  const { hash } = useLocation()
  const ready = Boolean(view)
  useEffect(() => {
    const target = ready && hash ? document.getElementById(hash.slice(1)) : null
    target?.scrollIntoView({ block: 'center' })
    target?.focus({ preventScroll: true })
  }, [ready, hash])

  if (loaded.error) return <LoadFailed onRetry={loaded.reload} />
  if (view === undefined) return <Loading />
  if (view === null) return <NotFound />
  const medals = view.medals.filter((m) => m.tier !== null).length
  return (
    <div className={styles.page}>
      <header>
        <h1 className={styles.title}>Achievements</h1>
        <p className={styles.count}>
          {view.earned.length} of {ACHIEVEMENTS.length} earned
        </p>
        {view.medals.length > 0 ? (
          <p className={styles.count}>
            <a href="#medals">
              {medals} of {view.medals.length} medals
            </a>
          </p>
        ) : null}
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
      {view.medals.length > 0 ? (
        <section className={styles.group} aria-labelledby="medals">
          <h2 id="medals" className={styles.h2} tabIndex={-1}>
            Medals
          </h2>
          <p className={styles.how}>
            These keep counting, from Bronze up to Diamond. The same question counts for its
            category again after 30 days.
          </p>
          {account?.kind === 'registered' && features?.leagues && view.shownMedals && medals > 0 ? (
            <p>
              <Link to="/settings">Show up to three in your private leagues</Link>
            </p>
          ) : null}
          <ul className={styles.items}>
            {view.medals.map((m) => (
              <MedalItem key={m.id} got={m} />
            ))}
          </ul>
        </section>
      ) : null}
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
