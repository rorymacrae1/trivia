import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { PrivateLeague as League } from '@t10/contracts'
import { formatInviteCode } from '@t10/domain'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { Dialog } from '../../components/Dialog'
import { EmptyState } from '../../components/EmptyState'
import { LeagueTable } from '../../components/LeagueTable'
import { LevelPicker } from '../../components/LevelPicker'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { PeriodPicker } from '../../components/PeriodPicker'
import { RecordTable } from '../../components/RecordTable'
import { ReportName } from '../../components/ReportName'
import { ShareAction } from '../../components/ShareAction'
import {
  periodNote,
  weekCaption,
  type LevelId,
  type PeriodId,
} from '../../components/leaguePeriods'
import { useAccount } from '../../hooks/useAccount'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useToday } from '../../hooks/useToday'
import { inviteText, playersText } from '../../lib/leagueInvite'
import { timeLeft } from '../../lib/leagueTarget'
import styles from './PrivateLeague.module.css'

/** One private league (ADR-0040): a single table, with no leagues above or below it. */
export function PrivateLeague() {
  const { leagueId = '' } = useParams()
  const { views } = useApp()
  const today = useToday()
  const { data, error, reload } = useAsync(
    () => views.privateLeague(leagueId),
    `${leagueId}|${today}`,
  )
  // The organiser's changes answer with the league as it is now.
  const [changed, setChanged] = useState<League | null>(null)
  const league = changed?.id === leagueId ? changed : data
  useDocumentTitle(`${league?.name ?? 'Private league'} · Tengle`)
  if (error && !league) return <LoadFailed onRetry={reload} />
  if (league === undefined) return <Loading />
  if (league === null)
    return (
      <EmptyState
        title="You're not in this league."
        body="To join a private league, ask its organiser for the invite."
        action={<LinkButton to="/league/private">Private leagues</LinkButton>}
      />
    )
  return <Board league={league} onChange={setChanged} onReload={reload} />
}

function Board({
  league,
  onChange,
  onReload,
}: {
  league: League
  onChange: (league: League) => void
  onReload: () => void
}) {
  const { clock } = useApp()
  const privateName = useAccount().account?.privateName
  const [period, setPeriod] = useState<PeriodId>('season')
  const [level, setLevel] = useState<LevelId>('overall')
  const { boards, levels, organiser } = league
  // An older server has no difficulties.
  const shown = levels ? level : 'overall'
  const views = (shown === 'overall' ? undefined : levels?.[shown]) ?? boards
  const players = boards.season.length
  return (
    <div className={styles.page}>
      <Link to="/league/private" className={styles.back}>
        All private leagues
      </Link>
      <header>
        <h1 className={styles.title}>{league.name}</h1>
        <p className={styles.muted}>
          Private league · {playersText(players)} · {timeLeft(league.week.endsAt, clock.now())}
        </p>
      </header>
      {organiser && players === 1 ? (
        <Invite league={league} code={organiser.code} onChange={onChange} />
      ) : null}
      <div className={styles.pickers}>
        <PeriodPicker period={period} onChange={setPeriod} />
        {levels ? <LevelPicker level={level} onChange={setLevel} /> : null}
      </div>
      {period === 'season' ? (
        <LeagueTable
          caption={weekCaption(shown)}
          standings={views.season.map(({ value, ...row }) => ({ ...row, points: value }))}
        />
      ) : (
        <RecordTable rows={views[period]} view={period} level={shown} />
      )}
      <p className={styles.muted}>{periodNote(period, shown, 'this league')}</p>
      {privateName !== undefined ? (
        <p className={styles.muted}>
          Players here see you as {privateName}. <Link to="/settings">Change your name</Link>
        </p>
      ) : null}
      {organiser && players > 1 ? (
        <>
          <Invite league={league} code={organiser.code} onChange={onChange} />
          <Members league={league} members={organiser.members} onChange={onChange} />
        </>
      ) : null}
      <div className={styles.foot}>
        {organiser ? <Rename id={league.id} name={league.name} onChange={onChange} /> : null}
        <ReportLeague id={league.id} onReported={onReload} />
        {league.reportableNames?.length ? (
          <ReportName names={league.reportableNames} kind="private" onReported={onReload} />
        ) : null}
        <Leave id={league.id} organiser={organiser !== null} last={players === 1} />
      </div>
    </div>
  )
}

/** Runs one of the organiser's changes and says so when it didn't work. */
function useChange(onChange: (league: League) => void) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async (change: () => Promise<League>): Promise<boolean> => {
    setBusy(true)
    setFailed(false)
    try {
      onChange(await change())
      return true
    } catch {
      setFailed(true)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, failed, run }
}

const FAILED = "That didn't work just now. Try again."

/** Only the organiser has the code, so only they decide who can come in. */
function Invite({
  league,
  code,
  onChange,
}: {
  league: League
  code: string
  onChange: (league: League) => void
}) {
  const { views } = useApp()
  const { busy, failed, run } = useChange(onChange)
  return (
    <Card as="section" className={styles.panel} aria-labelledby="invite-title">
      <h2 id="invite-title" className={styles.h2}>
        Invite people you know
      </h2>
      <p>
        <span className={styles.muted}>Code: </span>
        <strong className={styles.code} role="status">
          {formatInviteCode(code)}
        </strong>
      </p>
      <p className={styles.muted}>
        Anyone with the code or link can join, so don't post it in public. A new code stops the old
        one working. Players already in stay in.
      </p>
      <div className={styles.actions}>
        <ShareAction
          text={inviteText(code, window.location.origin)}
          title="Join my private league on Tengle"
          label="Share invite"
          kind={null}
          revealOnFailure
        />
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void run(() => views.newPrivateLeagueInvite(league.id))}
        >
          New code
        </Button>
      </div>
      {failed ? <p role="alert">{FAILED}</p> : null}
    </Card>
  )
}

type Member = NonNullable<League['organiser']>['members'][number]

function Members({
  league,
  members,
  onChange,
}: {
  league: League
  members: readonly Member[]
  onChange: (league: League) => void
}) {
  const { views } = useApp()
  const { busy, failed, run } = useChange(onChange)
  const [asking, setAsking] = useState<Member | null>(null)
  const remove = async (member: Member) => {
    if (await run(() => views.removePrivateLeagueMember(league.id, member.memberId)))
      setAsking(null)
  }
  return (
    <Card as="section" className={styles.panel} aria-labelledby="members-title">
      <h2 id="members-title" className={styles.h2}>
        Manage players
      </h2>
      <ul className={styles.members}>
        {members.map((m) => (
          <li key={m.memberId} className={styles.member}>
            <span className={styles.name}>{m.username}</span>
            <Button
              variant="secondary"
              aria-label={`Remove ${m.username}`}
              onClick={() => setAsking(m)}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <Dialog open={asking !== null} onClose={() => setAsking(null)} titleId="remove-title">
        <h2 id="remove-title" className={styles.h2}>
          Remove {asking?.username}?
        </h2>
        <p className={styles.dialogBody}>
          They come off the table and can't see it any more. The invite code changes too, so they
          can't come back unless you send them the new one.
        </p>
        {failed ? <p role="alert">{FAILED}</p> : null}
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setAsking(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (asking) void remove(asking)
            }}
          >
            Remove
          </Button>
        </div>
      </Dialog>
    </Card>
  )
}

/** The organiser types a new name (ADR-0040, amended): the same rules as a player's name are checked on the server. */
function Rename({
  id,
  name,
  onChange,
}: {
  id: string
  name: string
  onChange: (league: League) => void
}) {
  const { views } = useApp()
  const [typed, setTyped] = useState(name)
  const [refused, setRefused] = useState(false)
  const { busy, failed, run } = useChange(onChange)
  const save = async () => {
    setRefused(false)
    const next = typed.trim()
    const saved = await run(() => views.renamePrivateLeague(id, next))
    if (!saved) setRefused(true)
  }
  return (
    <form
      className={styles.field}
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <label className={styles.label} htmlFor="rename-league">
        League name
      </label>
      <div className={styles.row}>
        <input
          id="rename-league"
          className={styles.input}
          autoComplete="off"
          maxLength={24}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-invalid={refused || undefined}
        />
        <Button type="submit" variant="ghost" disabled={busy || typed.trim() === ''}>
          Save name
        </Button>
      </div>
      {refused || failed ? (
        <p role="alert">That name can&apos;t be used, or it didn&apos;t save. Try another.</p>
      ) : null}
    </form>
  )
}

/** Any member: a name that isn't wanted goes at once, and the league gets a made-up one. */
function ReportLeague({ id, onReported }: { id: string; onReported: () => void }) {
  const { views } = useApp()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const report = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await views.reportPrivateLeagueName(id)
      onReported()
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }
  return (
    <>
      <Button variant="ghost" disabled={busy} onClick={() => void report()}>
        Report league name
      </Button>
      {failed ? <p role="alert">{FAILED}</p> : null}
    </>
  )
}

function Leave({ id, organiser, last }: { id: string; organiser: boolean; last: boolean }) {
  const { views } = useApp()
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  const action = last ? 'Delete league' : 'Leave league'
  const leave = async () => {
    try {
      await views.leavePrivateLeague(id)
      void navigate('/league/private', { replace: true })
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <Button variant="ghost" onClick={() => setAsking(true)}>
        {action}
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} titleId="leave-title">
        <h2 id="leave-title" className={styles.h2}>
          {action}?
        </h2>
        <p className={styles.dialogBody}>
          {last
            ? "You're the only player, so the league and its invite go too."
            : organiser
              ? 'You come off the table. Whoever has been in the league longest after you becomes the organiser.'
              : 'You come off the table. To come back, you need the invite again.'}{' '}
          Your rounds and streak stay.
        </p>
        {failed ? <p role="alert">Couldn't leave just now. Try again.</p> : null}
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setAsking(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void leave()}>
            {last ? 'Delete' : 'Leave'}
          </Button>
        </div>
      </Dialog>
    </>
  )
}
