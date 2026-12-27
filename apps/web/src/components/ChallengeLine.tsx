import {
  challengeLevels,
  challengePath,
  challengeStanding,
  DIFFICULTIES,
  levelList,
  type Challenge,
} from '@t10/domain'
import { Link } from 'react-router'
import { useChallenge } from '../hooks/useChallenge'
import { cx } from './cx'
import styles from './ChallengeLine.module.css'

/** How these scores compare with the friend's whose link was opened (ADR-0036). Nothing without one. */
export function ChallengeLine({ dateKey, scores, className }: Challenge & { className?: string }) {
  const challenge = useChallenge(dateKey)
  if (!challenge) return null
  const { friend, you, max } = challengeStanding(challenge, scores)
  if (max === 0) return null
  const shared = challengeLevels(challenge).filter((d) => scores[d] !== undefined)
  const on = shared.length === DIFFICULTIES.length ? '' : ` on ${levelList(shared)}`
  return (
    <p className={cx(styles.line, className)}>
      {you > friend
        ? `You beat your friend${on}, ${you} to ${friend}.`
        : you < friend
          ? `Your friend is ahead${on}, ${friend} to ${you}.`
          : `You and your friend are level${on}, on ${you} each.`}{' '}
      <Link to={challengePath(challenge)}>See the challenge</Link>
    </p>
  )
}
