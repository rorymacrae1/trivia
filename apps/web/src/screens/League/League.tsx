import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { LastLeagueWeek, LeagueView } from '@t10/contracts'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { LeagueTable, type TableRow } from '../../components/LeagueTable'
import { LeagueTabs } from '../../components/LeagueTabs'
import { LevelPicker } from '../../components/LevelPicker'
import { Loading } from '../../components/Loading'
import { NamePicker } from '../../components/NamePicker'
import { PeriodPicker } from '../../components/PeriodPicker'
import {
  levelName,
  periodNote,
  weekCaption,
  type LevelId,
  type PeriodId,
} from '../../components/leaguePeriods'
import { RecordTable } from '../../components/RecordTable'
import { ReportName } from '../../components/ReportName'
import { SignInOptions } from '../../components/SignInOptions'
import { useAccount } from '../../hooks/useAccount'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useLeagueClimb } from '../../hooks/useLeagueClimb'
import { usePendingInvite } from '../../hooks/usePendingInvite'
import { useToday } from '../../hooks/useToday'
import { leagueTargetText, ordinal, resultsText, TIER, timeLeft } from '../../lib/leagueTarget'
import styles from './League.module.css'

/** The server gives a place a few seconds after the Daily finishes. */
const PLACING_RETRY_MS = 4_000
/** The wait doubles up to this, so a long wait (for the week to settle) is not polled every few seconds. */
const PLACING_RETRY_MAX_MS = 60_000
/** After this many retries the page stops promising "a moment" and says the points are safe. */
const PLACING_SLOW_AFTER = 4

/** `tiers`: there are leagues above Bronze (ADR-0049). Without them nothing is said about which one, or moving. */
export function lastWeekText(
  { tier, rank, points, outcome, review }: LastLeagueWeek,
  tiers = true,
): string {
  const where = tiers ? ` in ${TIER[tier]}` : ''
  const place = `Last week you came ${ordinal(rank)}${where} with ${points} ${points === 1 ? 'point' : 'points'}`
  if (review === 'held')
    return tiers
      ? `${place}. We're checking that score, so you haven't changed league yet.`
      : `${place}. We're checking that score.`
  if (review === 'upheld') return `${place}. We checked that score and it didn't count.`
  if (!tiers) return `${place}.`
  if (outcome === 'promoted') return `${place} and moved up.`
  if (outcome === 'relegated') return `${place} and moved down.`
  return `${place} and stayed.`
}

/** Whether there are leagues above Bronze to move to (ADR-0049). */
const useTiers = () => useAccount().features?.leagueTiers === true

export function League() {
  useDocumentTitle('League · Tengle')
  usePendingInvite()
  const { views, clock } = useApp()
  const today = useToday()
  const loaded = useAsync(() => views.league(), today)
  const { data, error, reload } = loaded
  // Kept while a newer answer loads, so the board doesn't blink.
  const [shown, setShown] = useState<LeagueView | null>(null)
  if (data && data !== shown) setShown(data)

  // The header can change the name while this page is open; the board has the old one until it is asked again.
  const name = useAccount().account?.name ?? null
  const boardName = useRef(name)
  useEffect(() => {
    if (boardName.current !== null && name !== null && boardName.current !== name) reload()
    boardName.current = name
  }, [name, reload])

  // From the kept answer, so a reload in flight does not look like the end of the wait. Last week's table changes too,
  // when its results come in.
  const placing =
    shown?.status === 'waiting' && (shown.reason === 'placing' || shown.resultsAt !== undefined)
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

  let body: ReactNode = <Loading />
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
      <LeagueTabs />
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
  const tiers = useTiers()
  // Those on the table shown: this week's, or last week's until there is one.
  const names =
    league.status === 'active'
      ? league.reportableNames
      : league.status === 'waiting'
        ? league.lastTable?.reportableNames
        : undefined
  switch (league.status) {
    case 'off':
      return (
        <EmptyState
          level="h2"
          title="Leagues aren't open yet."
          body="Play the Daily to build your streak in the meantime."
          action={
            <LinkButton to="/daily" needsConnection>
              Play today's Daily
            </LinkButton>
          }
        />
      )
    case 'sign-in':
      return (
        <Card className={styles.panel}>
          <h2 className={styles.h2}>Play in a league</h2>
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
          {league.lastWeek ? (
            <p className={styles.last}>{lastWeekText(league.lastWeek, tiers)}</p>
          ) : league.firstWeek ? (
            <p className={styles.last}>
              This is your first league week. Every Daily point you score until Sunday counts
              {tiers ? ', and finishing near the top moves you up a league.' : '.'}
            </p>
          ) : null}
          {league.status === 'active' ? (
            <Standings league={league} />
          ) : league.reason === 'placing' ? (
            <p role="status">
              {league.resultsAt !== undefined
                ? resultsText(league.resultsAt, now)
                : slow
                  ? 'This is taking longer than usual. Your points are safe, and you can leave this page.'
                  : 'Finding your league. This can take a moment.'}
            </p>
          ) : (
            // Only from a server from before ADR-0050: everyone in leagues now has a place.
            <EmptyState
              level="h2"
              title="Play a Daily to enter this week's league."
              body="Your place comes with your first finished round of the week."
              action={
                <LinkButton to="/daily" needsConnection>
                  Play today's Daily
                </LinkButton>
              }
            />
          )}
          {league.status === 'waiting' && league.lastTable ? (
            <section className={styles.lastTable} aria-labelledby="last-table">
              <h3 id="last-table" className={styles.h3}>
                Last week's table
              </h3>
              <Standings league={league.lastTable} last={{ final: league.lastTable.final }} />
            </section>
          ) : null}
          {names?.length ? <ReportName names={names} kind="main" onReported={onChange} /> : null}
        </>
      )
  }
}

/** What it takes this week (Overall only: it alone decides who moves). */
function Target({ rows }: { rows: Parameters<typeof leagueTargetText>[0] }) {
  const text = leagueTargetText(rows)
  return text ? <p className={styles.target}>{text}</p> : null
}

type ActiveLeague = Extract<LeagueView, { status: 'active' }>
/** A row that says nothing about who moves, not even that they stay. */
const withoutMove = (row: TableRow): TableRow => ({ ...row, outcome: undefined })

type LastTable = NonNullable<Extract<LeagueView, { status: 'waiting' }>['lastTable']>

/**
 * The players of this week's league, over the period picked (ADR-0037), by all points or one difficulty's (ADR-0046).
 * The difficulty stays when the period changes. `last`: it is last week's league, shown until this week's is there
 * (ADR-0047).
 */
function Standings(
  props: { league: ActiveLeague; last?: never } | { league: LastTable; last: { final: boolean } },
) {
  const { league, last } = props
  const tiers = useTiers()
  const [period, setPeriod] = useState<PeriodId>('season')
  const [level, setLevel] = useState<LevelId>('overall')
  const { records, levelRecords, boards } = league
  // An older server has no difficulties for some views, or none at all.
  const hasLevels = (period === 'season' ? boards : levelRecords) !== undefined
  const shown = hasLevels ? level : 'overall'
  const rows =
    period === 'season'
      ? undefined
      : (shown === 'overall' ? records : levelRecords?.[shown])?.[period]
  return (
    <>
      {records || hasLevels ? (
        <div className={styles.pickers}>
          {records ? (
            <PeriodPicker
              period={period}
              onChange={setPeriod}
              {...(last && { week: 'Last week' })}
            />
          ) : null}
          {hasLevels ? <LevelPicker level={level} onChange={setLevel} /> : null}
        </div>
      ) : null}
      {period !== 'season' && rows ? (
        <>
          <RecordTable rows={rows} view={period} level={shown} />
          <p className={styles.muted}>
            {periodNote(period, shown, 'leagues')}
            {last || !tiers ? null : ' Who moves up or down is decided on Weekly, Overall.'}
          </p>
        </>
      ) : props.last ? (
        <LastWeek league={props.league} level={shown} />
      ) : (
        <Week league={props.league} level={shown} />
      )}
    </>
  )
}

/**
 * The week. Overall decides who moves up or down. Each difficulty is the same players on that difficulty's points
 * alone, for looking at (ADR-0019 §7).
 */
function Week({ league, level }: { league: ActiveLeague; level: LevelId }) {
  const tiers = useTiers()
  const { progress } = useApp()
  const me = league.standings.find((r) => r.you)
  const climbed = useLeagueClimb(
    progress,
    me
      ? { week: league.week.firstDate, tier: league.tier, username: me.username, rank: me.rank }
      : null,
  )
  const rows: readonly TableRow[] =
    (level === 'overall' ? undefined : league.boards?.[level]) ?? league.standings
  const mine = rows.find((r) => r.you)
  const name = levelName(level)

  return (
    <>
      {me?.daysPlayed === 0 ? null : <Target rows={league.standings} />}
      {mine?.daysPlayed === 0 ? (
        <p role="status">
          {name === null
            ? "You haven't played this week. Play today's Daily to get your first points."
            : `You haven't played ${name} this week. Play today's Daily to get on this board.`}{' '}
          <Link to="/daily">Go to the Daily</Link>
        </p>
      ) : null}
      {name === null && climbed !== null && me ? (
        <p className={styles.climb}>
          Up {climbed - me.rank} {climbed - me.rank === 1 ? 'place' : 'places'} since you last
          looked.
        </p>
      ) : null}
      <LeagueTable
        standings={tiers ? rows : rows.map(withoutMove)}
        climbedFrom={name === null ? climbed : null}
        caption={weekCaption(level)}
      />
      {!tiers ? (
        <p className={styles.muted}>
          {name === null
            ? 'Level on points? The best single day wins, then whoever finished first.'
            : `${name} points only.`}{' '}
          Everyone plays in Bronze for now. More leagues open when there are enough players.
        </p>
      ) : name === null ? (
        <p className={styles.muted}>
          ▲ moves up and ▼ moves down when the week ends on Sunday. Level on points? The best single
          day wins, then whoever finished first.
        </p>
      ) : (
        <p className={styles.muted}>
          {name} points only. Who moves up or down is decided on Overall.
        </p>
      )}
    </>
  )
}

/** Last week as it ended. No target and no climb: nothing on it can be played for any more. */
function LastWeek({ league, level }: { league: LastTable; level: LevelId }) {
  const tiers = useTiers()
  const rows: readonly TableRow[] =
    (level === 'overall' ? undefined : league.boards?.[level]) ?? league.standings
  const name = levelName(level)
  return (
    <>
      <LeagueTable standings={tiers ? rows : rows.map(withoutMove)} caption={weekCaption(level)} />
      <p className={styles.muted}>
        {name !== null
          ? `${name} points only, from last week.`
          : league.final
            ? `Last week's final places.${tiers ? ' ▲ moved up and ▼ moved down.' : ''}`
            : `Last week's places aren't final yet.${tiers ? ' ▲ is on course to move up and ▼ to move down.' : ''}`}
      </p>
    </>
  )
}

function Rules() {
  const tiers = useTiers()
  return (
    <ul className={styles.rules}>
      <li>Up to 100 players. A new week starts every Monday.</li>
      <li>Every point you score in the Daily counts. Catch-up and Unlimited don't.</li>
      {tiers ? (
        <li>Finish near the top to move up a league. Finish near the bottom and you move down.</li>
      ) : (
        <li>Everyone plays in Bronze for now. More leagues open when there are enough players.</li>
      )}
    </ul>
  )
}

/** Joining is when the name becomes public, so it can be changed right here (ADR-0019 §7, ADR-0041). */
function Join({ username, onJoined }: { username: string; onJoined: () => void }) {
  const { views } = useApp()
  const [state, setState] = useState<'idle' | 'joining' | 'failed'>('idle')
  const join = async () => {
    setState('joining')
    try {
      await views.joinLeague()
      onJoined()
    } catch {
      setState('failed')
    }
  }
  return (
    <Card className={styles.panel}>
      <h2 className={styles.h2}>Join a league</h2>
      <Rules />
      <NamePicker league="main" label="Your name in the league" name={username} />
      <div className={styles.actions}>
        <Button onClick={join} disabled={state === 'joining'}>
          Join
        </Button>
      </div>
      {state === 'failed' ? <p role="alert">Couldn't join just now. Try again.</p> : null}
    </Card>
  )
}
