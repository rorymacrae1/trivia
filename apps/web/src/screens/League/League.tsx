import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { LastLeagueWeek, LeagueView } from '@t10/contracts'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { ChoiceChip } from '../../components/ChoiceChip'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { LeagueTable, type TableRow } from '../../components/LeagueTable'
import { SignInOptions } from '../../components/SignInOptions'
import { UsernameField, checkUsername, usernameMessage } from '../../components/UsernameField'
import { useAccount } from '../../hooks/useAccount'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useLeagueClimb } from '../../hooks/useLeagueClimb'
import { useToday } from '../../hooks/useToday'
import { leagueTargetText, ordinal, TIER } from '../../lib/leagueTarget'
import styles from './League.module.css'

/** The server gives a place a few seconds after the Daily finishes. */
const PLACING_RETRY_MS = 4_000
/** The wait doubles up to this, so a long wait (the weekly settle) is not polled every few seconds. */
const PLACING_RETRY_MAX_MS = 60_000
/** After this many retries the page stops promising "a moment" and says when the place arrives. */
const PLACING_SLOW_AFTER = 4

const HOUR = 3_600_000

/** "3 days left", then hours on the last day. */
export function timeLeft(endsAt: string, now: number): string {
  const ms = Date.parse(endsAt) - now
  if (ms <= 0) return 'This week has ended'
  const days = Math.floor(ms / (24 * HOUR))
  if (days >= 1) return `${days} ${days === 1 ? 'day' : 'days'} left`
  const hours = Math.floor(ms / HOUR)
  return hours >= 1 ? `${hours} ${hours === 1 ? 'hour' : 'hours'} left` : 'Under an hour left'
}

export function lastWeekText({ tier, rank, points, outcome, review }: LastLeagueWeek): string {
  const place = `Last week you came ${ordinal(rank)} in ${TIER[tier]} with ${points} points`
  if (review === 'held')
    return `${place}. We're checking that score, so you haven't changed league yet.`
  if (review === 'upheld') return `${place}. We checked that score and it didn't count.`
  if (outcome === 'promoted') return `${place} and moved up.`
  if (outcome === 'relegated') return `${place} and moved down.`
  return `${place} and stayed.`
}

export function League() {
  useDocumentTitle('League · Top 10 Trivia')
  const { views, clock } = useApp()
  const today = useToday()
  const loaded = useAsync(() => views.league(), today)
  const { data, error, reload } = loaded
  // Kept while a newer answer loads, so the board doesn't blink.
  const [shown, setShown] = useState<LeagueView | null>(null)
  if (data && data !== shown) setShown(data)

  // From the kept answer, so a reload in flight does not look like the end of the wait.
  const placing = shown?.status === 'waiting' && shown.reason === 'placing'
  const [retries, setRetries] = useState(0)
  if (!placing && retries !== 0) setRetries(0)
  useEffect(() => {
    // Only once an answer is in: the next wait starts when this one lands, never while one is in flight.
    if (!placing || !data) return
    const wait = Math.min(PLACING_RETRY_MAX_MS, PLACING_RETRY_MS * 2 ** retries)
    const timer = window.setTimeout(() => {
      setRetries((n) => n + 1)
      reload()
    }, wait)
    return () => window.clearTimeout(timer)
  }, [placing, data, reload, retries])

  let body: ReactNode = null
  if (error) {
    body = (
      <EmptyState
        level="h2"
        title="Couldn't load your league."
        body="Check your connection and try again."
        action={<Button onClick={reload}>Try again</Button>}
      />
    )
  } else if (shown) {
    body = (
      <Content
        league={shown}
        now={clock.now()}
        onChange={reload}
        slow={retries >= PLACING_SLOW_AFTER}
      />
    )
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>League</h1>
      {body}
    </div>
  )
}

function Content({
  league,
  now,
  onChange,
  slow,
}: {
  league: LeagueView
  now: number
  onChange: () => void
  /** The place has been slow to arrive: say when it will, instead of "a moment". */
  slow: boolean
}) {
  switch (league.status) {
    case 'off':
      return (
        <EmptyState
          level="h2"
          title="Leagues aren't open yet."
          body="Play the Daily to build your streak in the meantime."
          action={<LinkButton to="/daily">Play today's Daily</LinkButton>}
        />
      )
    case 'sign-in':
      return (
        <Card className={styles.panel}>
          <h2 className={styles.h2}>Play in a weekly league</h2>
          <Rules />
          <p className={styles.muted}>Sign in to join. Your rounds and streak are saved too.</p>
          <div className={styles.actions}>
            <SignInOptions returnTo="league" />
          </div>
        </Card>
      )
    case 'not-joined':
      return <Join username={league.username} onJoined={onChange} />
    case 'waiting':
    case 'active':
      return (
        <>
          <header className={styles.head}>
            <h2 className={styles.tier}>{TIER[league.tier]} League</h2>
            <p className={styles.muted}>{timeLeft(league.week.endsAt, now)}</p>
          </header>
          {league.lastWeek ? <p className={styles.last}>{lastWeekText(league.lastWeek)}</p> : null}
          {league.status === 'active' ? <Target rows={league.standings} /> : null}
          {league.status === 'active' ? (
            <Standings league={league} />
          ) : league.reason === 'placing' ? (
            <p role="status">
              {slow
                ? "Your place arrives once last week's results are in, usually within the hour. You can leave this page."
                : 'Finding your league. This can take a moment.'}
            </p>
          ) : (
            <EmptyState
              level="h2"
              title="Play a Daily to enter this week's league."
              body="Your place comes with your first finished round of the week."
              action={<LinkButton to="/daily">Play today's Daily</LinkButton>}
            />
          )}
          <Leave onLeft={onChange} />
        </>
      )
  }
}

type BoardId = 'overall' | 'easy' | 'medium' | 'hard'
const BOARDS: { id: BoardId; label: string }[] = [
  { id: 'overall', label: 'Overall' },
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
]

/**
 * Overall decides who moves up or down. Each difficulty is the same players on that difficulty's points alone, for
 * looking at (ADR-0019 §7).
 */
/** What it takes this week (Overall only: it alone decides who moves). */
function Target({ rows }: { rows: Parameters<typeof leagueTargetText>[0] }) {
  const text = leagueTargetText(rows)
  return text ? <p className={styles.target}>{text}</p> : null
}

function Standings({ league }: { league: Extract<LeagueView, { status: 'active' }> }) {
  const { progress } = useApp()
  const [board, setBoard] = useState<BoardId>('overall')
  const me = league.standings.find((r) => r.you)
  const climbed = useLeagueClimb(
    progress,
    me
      ? { week: league.week.firstDate, tier: league.tier, username: me.username, rank: me.rank }
      : null,
  )
  const { boards } = league
  const shown = BOARDS.find((b) => b.id === board) ?? BOARDS[0]
  const rows: readonly TableRow[] =
    (board === 'overall' ? undefined : boards?.[board]) ?? league.standings
  const mine = rows.find((r) => r.you)
  const level = board === 'overall' ? null : shown?.label

  return (
    <>
      {boards ? (
        <div className={styles.boards} role="radiogroup" aria-label="Show points from">
          {BOARDS.map((b) => (
            <ChoiceChip
              key={b.id}
              type="radio"
              name="league-board"
              label={b.label}
              checked={board === b.id}
              onChange={() => setBoard(b.id)}
            />
          ))}
        </div>
      ) : null}
      {level !== null && mine?.daysPlayed === 0 ? (
        <p role="status">
          You haven't played {level} this week. Play today's Daily to get on this board.{' '}
          <Link to="/daily">Go to the Daily</Link>
        </p>
      ) : null}
      {level === null && climbed !== null && me ? (
        <p className={styles.climb}>
          Up {climbed - me.rank} {climbed - me.rank === 1 ? 'place' : 'places'} since you last
          looked.
        </p>
      ) : null}
      <LeagueTable
        standings={rows}
        climbedFrom={level === null ? climbed : null}
        caption={
          level === null
            ? 'Players in your league, highest points first'
            : `Players in your league, highest ${level} points first`
        }
      />
      {level === null ? (
        <p className={styles.muted}>
          ▲ moves up and ▼ moves down when the week ends. Level on points? The best single day wins,
          then whoever finished first.
        </p>
      ) : (
        <p className={styles.muted}>
          {level} points only. Who moves up or down is decided on Overall.
        </p>
      )}
    </>
  )
}

function Rules() {
  return (
    <ul className={styles.rules}>
      <li>Up to 30 players, Monday to Sunday.</li>
      <li>Every point you score in the Daily counts. Catch-up and Unlimited don't.</li>
      <li>Finish near the top to move up a league. Finish near the bottom and you move down.</li>
    </ul>
  )
}

/** Joining is when the name becomes public, so it can be changed right here (amendment 2026-12-22). */
function Join({ username, onJoined }: { username: string; onJoined: () => void }) {
  const { views } = useApp()
  const { setName } = useAccount()
  const [name, setValue] = useState(username)
  const [saved, setSaved] = useState(username)
  const [nameError, setNameError] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'joining' | 'failed'>('idle')
  const join = async (e: FormEvent) => {
    e.preventDefault()
    const problem = checkUsername(name)
    if (problem) return setNameError(problem)
    setState('joining')
    try {
      if (name !== saved) {
        const result = await views.updateUsername(name)
        if (!result.ok) {
          setNameError(usernameMessage(result.reason))
          setState('idle')
          return
        }
        setSaved(result.name)
        setName(result.name)
      }
      await views.joinLeague()
      onJoined()
    } catch {
      setState('failed')
    }
  }
  return (
    <Card className={styles.panel}>
      <h2 className={styles.h2}>Join a weekly league</h2>
      <Rules />
      <form className={styles.panel} onSubmit={join} noValidate>
        <UsernameField
          id="league-name"
          label="Your name in the league"
          value={name}
          onChange={(v) => {
            setValue(v)
            setNameError(null)
          }}
          error={nameError}
          disabled={state === 'joining'}
        />
        <div className={styles.actions}>
          <Button type="submit" disabled={state === 'joining'}>
            Join
          </Button>
        </div>
      </form>
      {state === 'failed' ? <p role="alert">Couldn't join just now. Try again.</p> : null}
    </Card>
  )
}

function Leave({ onLeft }: { onLeft: () => void }) {
  const { views, progress } = useApp()
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  const leave = async () => {
    try {
      await views.leaveLeague()
      await progress.clearLeaguePlace()
      setAsking(false)
      onLeft()
    } catch {
      setFailed(true)
    }
  }
  return (
    <div className={styles.leave}>
      <Button variant="ghost" onClick={() => setAsking(true)}>
        Leave leagues
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} titleId="leave-title">
        <h2 id="leave-title" className={styles.h2}>
          Leave leagues?
        </h2>
        <p className={styles.dialogBody}>
          Your name comes off the board and your league results are deleted. If you join again, you
          start in Bronze. Your rounds and streak stay.
        </p>
        {failed ? <p role="alert">Couldn't leave just now. Try again.</p> : null}
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setAsking(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={leave}>
            Leave
          </Button>
        </div>
      </Dialog>
    </div>
  )
}
