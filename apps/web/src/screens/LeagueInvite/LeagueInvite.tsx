import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { formatInviteCode, parseInviteCode } from '@t10/domain'
import { Button, LinkButton } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { LoadFailed } from '../../components/LoadFailed'
import { Loading } from '../../components/Loading'
import { NamePicker } from '../../components/NamePicker'
import { SignInOptions } from '../../components/SignInOptions'
import type { InviteView } from '../../data/views/types'
import { useAccount } from '../../hooks/useAccount'
import { useApp } from '../../hooks/useApp'
import { useAsync } from '../../hooks/useAsync'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { REFUSED, playersText } from '../../lib/leagueInvite'
import styles from './LeagueInvite.module.css'

/** What an invite is to, before joining (ADR-0040). The code is after the # in the address. */
export function LeagueInvite() {
  useDocumentTitle('League invite · Tengle')
  const { views } = useApp()
  const code = parseInviteCode(useLocation().hash.slice(1))
  const { data, error, reload } = useAsync(
    async (): Promise<InviteView> =>
      code === null ? { status: 'gone' } : views.privateLeagueInvite(code),
    code ?? '',
  )
  if (error) return <LoadFailed onRetry={reload} />
  if (!data) return <Loading />
  if (data.status === 'joined') return <Navigate to={`/league/private/${data.id}`} replace />
  if (data.status === 'gone' || code === null)
    return (
      <EmptyState
        title="That invite doesn't work."
        body="The code may be wrong, or the organiser may have changed it. Ask them for a new one."
        action={<LinkButton to="/league/private">Private leagues</LinkButton>}
      />
    )
  if (data.status === 'sign-in') return <SignInFirst code={code} />
  if (data.status === 'full')
    return (
      <EmptyState
        title={`${data.name} is full.`}
        body="A private league holds 30 players. Someone has to leave before you can join."
        action={<LinkButton to="/league/private">Private leagues</LinkButton>}
      />
    )
  return <Join code={code} name={data.name} players={data.players} />
}

function SignInFirst({ code }: { code: string }) {
  const { progress } = useApp()
  // Signing in leaves the site and comes back to the league page, which picks the invite up again.
  useEffect(() => void progress.saveLeagueInvite(code), [progress, code])
  return (
    <Card className={styles.panel}>
      <h1 className={styles.title}>You're invited to a private league</h1>
      <p>Sign in to see it. Your rounds and streak are saved too.</p>
      <SignInOptions returnTo="league" />
      <section className={styles.elsewhere} aria-labelledby="elsewhere-title">
        <h2 id="elsewhere-title" className={styles.h2}>
          Already signed in somewhere else?
        </h2>
        <p className={styles.muted}>
          Links can open in a different browser from the one you play in. Open Tengle where you
          usually play, go to League, then Private leagues, and enter this code:
        </p>
        <p className={styles.code}>{formatInviteCode(code)}</p>
      </section>
    </Card>
  )
}

/** Joining is when the others see the name, so it can be changed right here, as in the main league. */
function Join({ code, name, players }: { code: string; name: string; players: number }) {
  const { views } = useApp()
  const navigate = useNavigate()
  const { account } = useAccount()
  const username = account?.name ?? null
  const privateName = account?.privateName
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const join = async () => {
    setBusy(true)
    setError(null)
    try {
      const joined = await views.joinPrivateLeague(code)
      if (joined.ok) return void navigate(`/league/private/${joined.id}`, { replace: true })
      setError(REFUSED[joined.reason])
    } catch {
      setError("Couldn't join just now. Try again.")
    }
    setBusy(false)
  }
  return (
    <Card className={styles.panel}>
      <div>
        <h1 className={styles.title}>Join {name}?</h1>
        <p className={styles.muted}>Private league · {playersText(players)}</p>
      </div>
      <p>
        Players in it will see your name, your Daily points and how many days you've played, from
        today on. Only join if you know who sent you the invite.
      </p>
      {privateName !== undefined ? (
        <NamePicker league="private" label="Your name in this league" name={privateName} />
      ) : null}
      <p>
        You'll join the main Tengle league too, if you're not in it yet. The players there, who you
        may not know, will see your points and days too, under your main league name. You can leave
        either league at any time.
      </p>
      {username !== null ? (
        <NamePicker league="main" label="Your name in the main league" name={username} />
      ) : null}
      <div className={styles.actions}>
        <Button onClick={join} disabled={busy}>
          Join
        </Button>
        <LinkButton to="/league/private" variant="ghost">
          Not now
        </LinkButton>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </Card>
  )
}
