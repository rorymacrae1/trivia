import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { SignInMethod } from '@t10/contracts'
import { OPERATOR } from '../../app/operator'
import { AdSwitch } from '../../components/AdSwitch'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { CheckRow } from '../../components/CheckRow'
import { DELETED_URL, DeleteProgressDialog } from '../../components/DeleteProgressDialog'
import { Dialog } from '../../components/Dialog'
import { GetAppButton } from '../../components/GetAppButton'
import { LatestAwards } from '../../components/LatestAwards'
import { LeaveLeagues } from '../../components/LeaveLeagues'
import { NamePicker } from '../../components/NamePicker'
import { ReminderCard } from '../../components/ReminderCard'
import { ReportLink } from '../../components/ReportLink'
import { ShownMedals } from '../../components/ShownMedals'
import { SignInOptions } from '../../components/SignInOptions'
import { METHOD_LABEL } from '../../components/signInMethods'
import { UsageSwitch } from '../../components/UsageSwitch'
import { DATA_SOURCE } from '../../data/source'
import { useAccount } from '../../hooks/useAccount'
import { useApp } from '../../hooks/useApp'
import { useCues } from '../../hooks/useCues'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useOnline } from '../../hooks/useOnline'
import { useReminder } from '../../hooks/useReminder'
import { cuesLabel } from '../../lib/cues'
import { isIos } from '../../lib/install'
import styles from './Settings.module.css'

/** Where a signed-out browser lands; the notice there says what happened (`SignInNotice`). */
export const SIGNED_OUT_URL = '/?account=signed-out'

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} className={styles.h2}>
        {title}
      </h2>
      {children}
    </section>
  )
}

/** Everything the player can change, and where to find help and the legal pages. Opened from the header. */
export function Settings() {
  useDocumentTitle('Settings · Tengle')
  const { on: cues, toggle: toggleCues } = useCues()
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Settings</h1>

      <Section id="account" title={DATA_SOURCE === 'api' ? 'Account' : 'Your progress'}>
        <Account />
        <LatestAwards heading="h3" />
      </Section>

      <Section id="playing" title="Playing">
        <ReminderCard heading="h3" explain />
        <Card>
          <CheckRow checked={cues} onChange={toggleCues}>
            {cuesLabel()}
          </CheckRow>
          {isIos() ? (
            <p className={styles.body}>
              You won't hear anything while your phone or tablet is in silent mode.
            </p>
          ) : null}
        </Card>
      </Section>

      <Section id="help" title="Help">
        <ul className={styles.links}>
          <li>
            <Link to="/how-to-play">How to play</Link>
          </li>
          <li>
            <Link to="/faqs">Common questions</Link>
          </li>
          {DATA_SOURCE === 'api' ? (
            <li>
              <ReportLink />
            </li>
          ) : null}
          <li>
            <a href={`mailto:${OPERATOR.email}`}>
              Contact us
              <span className={styles.detail}>{OPERATOR.email}</span>
            </a>
          </li>
        </ul>
        <GetAppButton className={styles.start} />
      </Section>

      <Section id="legal" title="Privacy and terms">
        <Card>
          <UsageSwitch />
          <p className={styles.body}>
            Daily totals that help us improve the game. They don't say who you are.
          </p>
          <AdSwitch />
        </Card>
        <ul className={styles.links}>
          <li>
            <Link to="/privacy">Privacy notice</Link>
          </li>
          <li>
            <Link to="/terms">Terms of use</Link>
          </li>
        </ul>
      </Section>
    </div>
  )
}

function Account() {
  const { account, failed, features } = useAccount()
  const online = useOnline()
  const [deleting, setDeleting] = useState(false)
  const registered = account?.kind === 'registered' && account.name !== null
  const kept = DATA_SOURCE !== 'api' ? 'device' : registered ? 'account' : 'guest'
  // Someone who hasn't played yet has nothing to delete.
  const canDelete = DATA_SOURCE !== 'api' || (account !== null && account.kind !== 'none')
  if (DATA_SOURCE === 'api' && account === null) {
    return failed || !online ? (
      <p className={styles.body}>
        Your account can't be loaded right now. Your progress is safe. Try again when you have a
        connection.
      </p>
    ) : null
  }
  return (
    <>
      {account && registered ? (
        <Card className={styles.stack}>
          <NamePicker
            league="main"
            label={account.privateName === undefined ? 'Your name' : 'Name in the main league'}
            name={account.name ?? ''}
          />
          {account.privateName !== undefined ? (
            <NamePicker
              league="private"
              label="Name in private leagues"
              name={account.privateName}
            />
          ) : null}
          {features?.leagues && features.achievements ? <ShownMedals /> : null}
          <Logins logins={account.logins} />
        </Card>
      ) : account && features?.signIn.length ? (
        <Card className={styles.stack}>
          <h3 className={styles.h3}>
            {account.kind === 'none' ? 'Played before?' : 'Save your progress'}
          </h3>
          <p className={styles.body}>
            {account.kind === 'none'
              ? "If you've played on another device, sign in the same way to carry on here."
              : "You're playing as a guest. Sign in to keep your rounds and streak, and play on any device."}
          </p>
          <SignInOptions returnTo="settings" />
        </Card>
      ) : account ? (
        <p className={styles.body}>You're playing as a guest.</p>
      ) : null}
      {canDelete ? (
        <div className={styles.actions}>
          {registered ? <SignOut /> : null}
          {registered && features?.leagues ? <LeaveLeagues /> : null}
          <Button variant="ghost" onClick={() => setDeleting(true)}>
            {registered ? 'Delete account' : 'Delete my progress'}
          </Button>
          <DeleteProgressDialog
            open={deleting}
            title={registered ? 'Delete your account?' : 'Delete your progress?'}
            action="Delete everything"
            kept={kept}
            onClose={() => setDeleting(false)}
            // A fresh load, so nothing of the deleted player is left on screen.
            onDeleted={() => window.location.assign(DELETED_URL)}
          />
        </div>
      ) : null}
    </>
  )
}

/** What the player can sign in with, and the ways they could add (ADR-0022 §4). */
function Logins({ logins }: { logins: readonly SignInMethod[] }) {
  const { features } = useAccount()
  const more = features?.signIn.some((m) => !logins.includes(m)) ?? false
  const names = logins.map((m) => METHOD_LABEL[m])
  return (
    <div className={styles.stack}>
      <h3 className={styles.h3}>Ways to sign in</h3>
      {names.length > 0 ? (
        <p className={styles.body}>
          You sign in with {new Intl.ListFormat('en-GB').format(names)}. Do the same on another
          device to carry on there.
        </p>
      ) : null}
      {more ? (
        <>
          <p className={styles.body}>Add another way, so you can always get back in.</p>
          <SignInOptions returnTo="settings" link except={logins} />
        </>
      ) : null}
    </div>
  )
}

function SignOut() {
  const { views, progress } = useApp()
  const { stopOnServer, forget } = useReminder()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const signOut = async () => {
    setBusy(true)
    setFailed(false)
    try {
      // The reminder is the account's, and this device may be shared.
      await stopOnServer()
      await views.signOut()
      await forget()
      await progress.clearLeaguePlace()
      // A fresh load, so nothing of the signed-in player is left on screen.
      window.location.assign(SIGNED_OUT_URL)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Sign out
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} titleId="sign-out-title">
        <div className={styles.stack}>
          <h2 id="sign-out-title" className={styles.h2}>
            Sign out?
          </h2>
          <p className={styles.body}>
            Your rounds and streak stay with your account. On this device you'll play as a new guest
            until you sign in again, and daily reminders stop here.
          </p>
          {failed ? <p role="alert">Couldn't sign out just now. Try again.</p> : null}
          <div className={styles.dialogActions}>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void signOut()} disabled={busy}>
              Sign out
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  )
}
