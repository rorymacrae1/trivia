import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import type { PrivateLeagueList } from '@t10/contracts'
import { parseInviteCode } from '@t10/domain'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { LeagueTabs } from '../../components/LeagueTabs'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { SignInOptions } from '../../components/SignInOptions'
import { useAccount } from '../../hooks/useAccount'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useToday } from '../../hooks/useToday'
import { REFUSED, inviteUrl, playersText } from '../../lib/leagueInvite'
import { ordinal } from '../../lib/leagueTarget'
import styles from './PrivateLeagues.module.css'

/** The private leagues the player is in, and the two ways into another (ADR-0040). */
export function PrivateLeagues() {
  useDocumentTitle('Private leagues · Tengle')
  const { views } = useApp()
  const { data, error, reload } = useAsync(() => views.privateLeagues(), useToday())
  let body: ReactNode = <Loading />
  if (error) body = <LoadFailed level="h2" onRetry={reload} />
  else if (data) body = <Content list={data} />
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>League</h1>
      <LeagueTabs />
      {body}
    </div>
  )
}

function Rules() {
  return (
    <ul className={styles.rules}>
      <li>One table for you and up to 29 friends or family. Nobody moves up or down.</li>
      <li>Every point you score in the Daily counts from the day you join.</li>
      <li>Only people with the invite can find it or see who's in it.</li>
    </ul>
  )
}

function Content({ list }: { list: PrivateLeagueList }) {
  if (list.status === 'off')
    return (
      <EmptyState
        level="h2"
        title="Leagues aren't open yet."
        body="Play the Daily to build your streak in the meantime."
      />
    )
  if (list.status === 'sign-in')
    return (
      <Card className={styles.panel}>
        <h2 className={styles.h2}>Play against people you know</h2>
        <Rules />
        <p className={styles.muted}>
          Sign in to start or join one. Your rounds and streak are saved too.
        </p>
        <SignInOptions returnTo="league" />
      </Card>
    )
  return (
    <>
      {list.leagues.length > 0 ? (
        <ul className={styles.leagues} aria-label="Your private leagues">
          {list.leagues.map((l) => (
            <li key={l.id}>
              <Link to={`/league/private/${l.id}`} className={styles.league}>
                <span className={styles.name}>{l.name}</span>
                <span className={styles.muted}>
                  {playersText(l.players)}
                  {l.players > 1 ? ` · You're ${ordinal(l.rank)} this season` : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <Start first={list.leagues.length === 0} />
      <EnterCode />
    </>
  )
}

function Start({ first }: { first: boolean }) {
  const { views } = useApp()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const username = useAccount().account?.name ?? null
  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const typed = name.trim()
      const made = await views.createPrivateLeague(typed === '' ? undefined : typed)
      if (made.ok) return void navigate(`/league/private/${made.id}`)
      setError(REFUSED[made.reason])
    } catch {
      setError("Couldn't start a league just now. Try again.")
    }
    setBusy(false)
  }
  return (
    <Card className={styles.panel}>
      <h2 className={styles.h2}>
        {first ? 'Play against people you know' : 'Start another league'}
      </h2>
      {first ? <Rules /> : null}
      <form
        className={styles.field}
        onSubmit={(e) => {
          e.preventDefault()
          void start()
        }}
      >
        <label className={styles.label} htmlFor="league-name">
          League name (optional)
        </label>
        <div className={styles.row}>
          <input
            id="league-name"
            className={styles.input}
            autoComplete="off"
            maxLength={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={busy}>
            Start a private league
          </Button>
        </div>
        <p className={styles.muted}>Leave it blank and the app picks a made-up name.</p>
      </form>
      <p className={styles.muted}>
        Starting a league joins the main Tengle league too, if you're not in it yet.
        {username !== null
          ? ` Players there, who you may not know, see you as ${username}.`
          : ''}{' '}
        <Link to="/settings">Change your names in Settings</Link>
      </p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Card>
  )
}

function EnterCode() {
  const navigate = useNavigate()
  const id = useId()
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const code = parseInviteCode(text)
    if (code === null) return setWrong(true)
    void navigate(inviteUrl(code))
  }
  return (
    <Card as="form" className={styles.panel} onSubmit={submit}>
      <h2 className={styles.h2}>Got an invite code?</h2>
      <div className={styles.field}>
        <label htmlFor={id} className={styles.label}>
          Code
        </label>
        <div className={styles.row}>
          <input
            id={id}
            className={styles.input}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setWrong(false)
            }}
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? `${id}-error` : undefined}
          />
          <Button type="submit" variant="secondary">
            Continue
          </Button>
        </div>
        {wrong ? (
          <p id={`${id}-error`} className={styles.error} role="alert">
            A code has 8 letters and numbers, like BCDF-2346.
          </p>
        ) : null}
      </div>
    </Card>
  )
}
