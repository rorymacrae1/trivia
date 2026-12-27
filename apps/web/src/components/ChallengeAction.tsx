import { buildChallengeText, challengeTotal, isChallengeOpen, type Challenge } from '@t10/domain'
import { useToday } from '../hooks/useToday'
import { ShareAction } from './ShareAction'

/** Sends a friend a link to beat these scores. Hidden once the day can't be played, and for 0: nothing to beat. */
export function ChallengeAction({
  label = 'Challenge a friend',
  ...challenge
}: Challenge & { label?: string }) {
  const today = useToday()
  if (!isChallengeOpen(challenge.dateKey, today) || challengeTotal(challenge).score === 0)
    return null
  return (
    <ShareAction
      text={buildChallengeText(challenge, window.location.origin)}
      title="Beat my score on Tengle"
      label={label}
      kind="challenge"
      revealOnFailure
      variant="secondary"
    />
  )
}
