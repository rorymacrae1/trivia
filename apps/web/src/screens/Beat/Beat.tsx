import { useEffect, useMemo } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import {
  challengeLevels,
  challengePath,
  challengeStanding,
  challengeTotal,
  isChallengeOpen,
  levelList,
  parseChallenge,
  type Challenge,
  type Difficulty,
} from '@t10/domain'
import { LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { ChallengeAction } from '../../components/ChallengeAction'
import { EmptyState } from '../../components/EmptyState'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { SaveProgressCard } from '../../components/SaveProgressCard'
import { useApp, type AppServices } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useStorageTick, useToday } from '../../hooks/useToday'
import { formatDate } from '../../lib/format'
import { catchUpRouteId, difficultyLabel } from '../../lib/roundId'
import styles from './Beat.module.css'

interface Mine {
  scores: Partial<Record<Difficulty, number>>
  playing: Difficulty[]
  /** Levels the server has no questions for. */
  unavailable: Difficulty[]
}

/** The player's own levels on the challenge's day, played then or caught up since. */
async function loadMine(app: AppServices, dateKey: string, today: string): Promise<Mine> {
  const active = await app.rounds.settle()
  const mine: Mine = { scores: {}, playing: [], unavailable: [] }
  if (dateKey === today) {
    const { summary, playing } = await app.views.daily(today)
    for (const { difficulty: d, result } of summary.rounds) {
      if (result) mine.scores[d] = result.score
      else if (playing.includes(d) || active === `daily-${d}`) mine.playing.push(d)
    }
    return mine
  }
  const day = (await app.views.catchUp(today)).find((x) => x.dateKey === dateKey)
  for (const { difficulty: d, state, score } of day?.levels ?? []) {
    if (state === 'played') mine.scores[d] = score ?? 0
    else if (state === 'playing') mine.playing.push(d)
    else if (state === 'unavailable') mine.unavailable.push(d)
  }
  return mine
}

function verdict(friend: number, you: number): string {
  if (you > friend) return 'You beat your friend'
  if (you < friend) return 'Your friend wins this one'
  return "It's a draw"
}

function OpenChallenge({ challenge, today }: { challenge: Challenge; today: string }) {
  const app = useApp()
  const tick = useStorageTick()
  const { dateKey } = challenge
  const loaded = useAsync(() => loadMine(app, dateKey, today), `${dateKey}|${today}|${tick}`)
  const mine = loaded.data
  const levels = challengeLevels(challenge)
  const standing = mine ? challengeStanding(challenge, mine.scores) : null
  const toPlay = standing ? standing.left.filter((d) => !mine?.unavailable.includes(d)) : []

  // Kept so the round and its results can show the score to beat. Someone who has played it all, the sender
  // included, has nothing left to beat.
  const keep = toPlay.length > 0
  useEffect(() => {
    if (keep) void app.progress.saveChallenge(challenge)
  }, [keep, app, challenge])

  if (loaded.error) return <LoadFailed onRetry={loaded.reload} />
  if (!mine || !standing) return <Loading />

  const total = challengeTotal(challenge)
  const next = toPlay[0]
  const over = standing.left.length === 0
  const isToday = dateKey === today
  const started = standing.max > 0

  return (
    <div className={styles.page}>
      <header className={styles.lead}>
        <p className={styles.eyebrow}>Beat my score · Daily {formatDate(dateKey)}</p>
        <h1 className={styles.title}>
          {over ? (
            verdict(standing.friend, standing.you)
          ) : (
            <>
              Can you beat <span className={styles.target}>{total}</span>?
            </>
          )}
        </h1>
        <p className={styles.sub}>
          {over
            ? `You scored ${standing.you} and your friend scored ${standing.friend}.`
            : `A friend scored ${total} on ${levelList(levels)}. You get the same questions, and one attempt.`}
        </p>
        <div className={styles.actions}>
          {next ? (
            <LinkButton
              to={`/play/${isToday ? `daily-${next}` : catchUpRouteId(dateKey, next)}/intro`}
              size="lg"
              variant="gold"
              needsConnection
            >
              {mine.playing.includes(next) ? 'Resume' : 'Play'} {difficultyLabel(next)}
            </LinkButton>
          ) : (
            <>
              <LinkButton to="/daily" size="lg" needsConnection={!isToday}>
                {isToday ? 'Back to Daily' : "Play today's Daily"}
              </LinkButton>
              <ChallengeAction dateKey={dateKey} scores={mine.scores} />
            </>
          )}
        </div>
        {next && !isToday ? (
          <p className={styles.note}>
            This Daily is over, so playing it won't change your streak or league points.
          </p>
        ) : null}
        {next && !started ? (
          <p className={styles.note}>
            New to Tengle? Name something in a Top 10. #1 scores 1, #10 scores 10.{' '}
            <Link to="/how-to-play">How to play</Link>
          </p>
        ) : null}
      </header>

      {next ? (
        <SaveProgressCard
          returnTo="challenge"
          className={styles.signIn}
          title="Already play Tengle?"
          body="Links can open in a browser where you're not signed in. Sign in before you play, so this score goes on your account."
        />
      ) : null}

      <Card className={styles.board}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Level</th>
              <th scope="col">Friend</th>
              <th scope="col">You</th>
            </tr>
          </thead>
          <tbody>
            {levels.map((d) => (
              <tr key={d}>
                <th scope="row">{difficultyLabel(d)}</th>
                <td>{challenge.scores[d]}</td>
                <td>
                  {mine.scores[d] ??
                    (mine.unavailable.includes(d) ? (
                      <span className={styles.none}>Not available</span>
                    ) : (
                      <span className={styles.none}>Not played</span>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

/** Where a "beat my score" link opens (ADR-0036). */
export function Beat() {
  useDocumentTitle('Beat my score · Tengle')
  const { date = '', scores = '' } = useParams()
  const today = useToday()
  const challenge = useMemo(() => parseChallenge(date, scores), [date, scores])
  const daily = (
    <LinkButton to="/daily" needsConnection>
      Play today's Daily
    </LinkButton>
  )

  if (!challenge || date > today) {
    return (
      <EmptyState
        title="This link doesn't work"
        body="Part of it may be missing. Ask your friend to send it again."
        action={daily}
      />
    )
  }
  if (!isChallengeOpen(date, today)) {
    return (
      <EmptyState
        title="This challenge has closed"
        body={`It was for the Daily on ${formatDate(date)}. A Daily can be played for 3 days after it ends.`}
        action={daily}
      />
    )
  }
  return <OpenChallenge challenge={challenge} today={today} />
}

/**
 * Where signing in from a challenge comes back to. The server is never told which challenge it was (ADR-0036), so this
 * goes on to the one this browser remembers, or Home when there is none left to play.
 */
export function BeatAgain() {
  const { progress } = useApp()
  const today = useToday()
  // With the query, which says how signing in went.
  const { search } = useLocation()
  const { data, error } = useAsync(() => progress.getChallenge(), 'challenge')
  if (data === undefined && !error) return <Loading />
  const pathname = data && isChallengeOpen(data.dateKey, today) ? challengePath(data) : '/'
  return <Navigate to={{ pathname, search }} replace />
}
