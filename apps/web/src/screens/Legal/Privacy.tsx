import { Link } from 'react-router'
import { OPERATOR } from '../../app/operator'
import { AdSwitch } from '../../components/AdSwitch'
import { DATA_SOURCE, type DataSource } from '../../data/source'
import { UsageSwitch } from '../../components/UsageSwitch'
import { useAccount } from '../../hooks/useAccount'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { adUnit } from '../../lib/ads'
import { Contact, LegalPage, List, Section } from './LegalPage'

/**
 * The privacy notice (ADR-0023 §5). It describes what the code does, so a change to what is collected, who receives
 * it or how long it is kept (ADR-0009 §7) changes this page too. A build that keeps everything on the device says so.
 */
export function Privacy({ source = DATA_SOURCE }: { source?: DataSource }) {
  useDocumentTitle('Privacy · Tengle')
  const server = source === 'api'
  const { features } = useAccount()
  const advertising = adUnit() !== null
  return (
    <LegalPage title="Privacy notice">
      <Section title="The short version">
        <List>
          <li>You can play without giving us your name or email address.</li>
          <li>
            {server
              ? 'We keep your answers, scores and streak so the game works, and to see how to improve it.'
              : 'Your answers, scores and streak stay in this browser. We never receive them.'}
          </li>
          <li>
            {advertising
              ? "We show adverts from Google after some rounds, only if you say yes. They aren't chosen using what you do online, and we don't give Google your answers, scores or name."
              : "We don't show adverts, sell your data or follow you around other websites."}
          </li>
        </List>
      </Section>

      <Section title="Who we are">
        {OPERATOR.name ? (
          <p>
            Tengle is run by <strong>{OPERATOR.name}</strong>, who is responsible for your data
            under UK data protection law.
            {OPERATOR.address ? ` Our address is ${OPERATOR.address}.` : ''} Email us at <Contact />
            .
          </p>
        ) : (
          <p>
            Tengle is still being tested. The name of who runs it will be added here before launch.
            Email us at <Contact />.
          </p>
        )}
      </Section>

      <Section title="What we collect and why">
        <List>
          {server ? (
            <>
              <li>
                <strong>Your game.</strong> When you first play, we create a guest account with a
                made-up name. We keep your rounds, the answers you type, scores, times and streak.
                {features?.achievements
                  ? ' We also keep which achievements and medals you have earned, worked out from those rounds and your league results, and when you were shown them. Only you can see them, unless you choose to show medals in your private leagues.'
                  : ''}{' '}
                We need this to run the game you asked to play. After a Daily is over, the players
                who finished it see totals for that day, such as how many people found each answer.
                Totals never include your name or what you typed. We also use rounds to improve the
                game, such as how many players come back or run out of time. To find right answers
                that we marked wrong, we read wrong answers from the last four weeks, without your
                name or account.
              </li>
              <li>
                <strong>Signing in, if you choose to.</strong> With Google or Apple, we keep an ID
                number they give us for you. Google also tells us your email address, but we don't
                keep it. If you sign in with a code by email, we keep your email address, because it
                is how you sign in.
              </li>
              <li>
                <strong>Leagues, if you join one.</strong> Starting a private league, or accepting
                an invite to one, joins the main league too. Other players in your league see your
                player name, points and days played. We look for scores that seem automated. A
                person checks them before anything happens.
              </li>
              <li>
                <strong>Your player names.</strong> You start with a made-up name. If you sign in,
                you can have one name in the main league and another in private leagues, which only
                the players in them see. You can type your own instead, but please don't use your
                full name or anything else that says who you are. You can go back to a made-up name
                at any time. If another player reports your name, we replace it and keep a note of
                it, so it can't be used again on your account. We don't keep who reported it.
              </li>
              <li>
                <strong>Private leagues, if you start or join one.</strong> Only players with the
                invite can join, and only players in the league see who's in it: your private league
                name, points and days played since you joined
                {features?.achievements
                  ? ', and up to three medals if you choose to show them'
                  : ''}
                . We don't list private leagues anywhere. You can leave at any time, and the player
                who runs the league can remove you.
              </li>
              <li>
                <strong>Reminders, if you turn them on.</strong> We keep the address your browser
                gives us for notifications and the hour you picked. Turning reminders off deletes
                it. We send no more than one reminder a day, and only if you haven't finished the
                Daily.
              </li>
              <li>
                <strong>Problems you report.</strong> If you use Report a problem, we keep what you
                write, the page you came from, your type of device, whether you use the installed
                app, and the version of the game. We don't link it to your account. We remove links
                and email addresses, but please don't include anything personal. We may use AI tools
                to help us read reports and fix problems.
              </li>
              <li>
                <strong>Your IP address.</strong> We use it to block abuse, such as someone flooding
                the game with requests. It also appears in our server logs. We don't store it with
                your account.
              </li>
              <li>
                <strong>A check that you're not a bot.</strong> When you first play, sign in or
                report a problem, Cloudflare may look at your IP address and details of your browser
                and device to tell people from bots. We only learn whether you passed.
              </li>
            </>
          ) : null}
          <li>
            <strong>Visits.</strong> We count page views to see what gets used: the page, the site
            you came from, your rough location (such as your city), and your type of device and
            browser. This uses no cookies and isn't linked to your game.
          </li>
          {server ? (
            <li>
              <strong>What gets used.</strong> We add up daily totals of visits and a few taps, such
              as sharing a score, turning on reminders or telling us a question looks wrong. We keep
              the totals only. They don't say who did it, and we can't link them to your game.
            </li>
          ) : null}
          <li>
            <strong>Errors.</strong> If something breaks, we may receive a report with the error,
            the page it happened on, your browser and device type, and the country you were in. We
            remove anything that points to you or your round.
          </li>
          {advertising ? (
            <li>
              <strong>Adverts, if you say yes.</strong> Google receives your IP address, the page
              you're on and details of your browser and device, and uses cookies to count adverts
              and stop fraud. We don't know how old you are, so we ask Google to treat everyone as a
              child. That means no adverts based on what you do online. If you say no, nothing is
              sent to Google for adverts and the game works the same.
            </li>
          ) : null}
        </List>
        <p>
          {server
            ? 'We run your game and account because you asked us to (our contract with you). '
            : ''}
          For {server ? 'security, visits, errors and improving the game' : 'visits and errors'}, we
          rely on our legitimate interest in keeping the game safe and working and in making it
          better.
          {advertising ? ' For adverts, we rely on your consent.' : ''}
        </p>
      </Section>

      <Section title="Cookies and storage">
        <p>
          {server
            ? 'We use one cookie to remember who you are between visits, and another for a few minutes while you sign in. The game needs both. We also save some progress in your browser. '
            : 'We use no cookies. The game saves your progress in your browser. '}
          Your browser also keeps a copy of the app's own files, so it opens without a connection.
          That copy holds nothing about you. Clearing your browser data removes all of this
          {server ? ', and if you play as a guest you will lose your rounds and streak.' : '.'}
        </p>
        {advertising ? (
          <p>
            Google's advertising script loads, and sets cookies, only after you say yes to adverts.
            We keep your answer in this browser.
          </p>
        ) : null}
      </Section>

      <Section title="Who helps us run the game">
        <List>
          <li>
            <strong>Vercel</strong> hosts the website and counts visits.
          </li>
          {server ? (
            <li>
              <strong>Render</strong> hosts the game server and database, in Germany.
            </li>
          ) : null}
          <li>
            <strong>Sentry</strong> receives error reports, stored in Germany.
          </li>
          {server ? (
            <li>
              <strong>Google, Apple or Brevo</strong>, only if you use them to sign in. Brevo sends
              the email codes.
            </li>
          ) : null}
          {server ? (
            <li>
              <strong>Cloudflare</strong> checks that players aren't bots, when they first play,
              sign in or report a problem.
            </li>
          ) : null}
          {advertising ? (
            <li>
              <strong>Google</strong> provides the adverts. Read{' '}
              <a href="https://policies.google.com/technologies/partner-sites">
                how Google uses information from sites that use its services
              </a>
              .
            </li>
          ) : null}
          {server ? (
            <li>
              <strong>Your browser's notification service</strong> (run by the company that makes
              your browser) delivers reminders, only if you turn them on. The reminder text is
              encrypted, so they can't read it.
            </li>
          ) : null}
        </List>
        <p>
          Some of these companies are based in the US and may handle data there. When they do, it
          must be protected by safeguards that UK law accepts. We may also share data if the law
          requires it.
        </p>
      </Section>

      <Section title="How long we keep it">
        <List>
          {server ? (
            <>
              <li>Guest accounts: deleted about 400 days after you last play.</li>
              <li>Accounts you sign in to: until you delete them.</li>
              <li>
                An email address you ask us to send a code to: about a day, if you don't finish
                signing in.
              </li>
              <li>
                A reminder: until you turn it off, your browser stops accepting it, or your account
                is deleted.
              </li>
              <li>Server logs: up to 30 days.</li>
              <li>Problems you report: about 180 days.</li>
            </>
          ) : (
            <li>Your progress: in your browser, until you reset it or clear your browser data.</li>
          )}
          <li>Error reports: up to 90 days.</li>
          <li>
            Visits: the code used to tell visitors apart is thrown away after 24 hours. Only totals
            that don't identify you are kept.
          </li>
          {server ? <li>Totals of what gets used: for as long as we run the game.</li> : null}
        </List>
      </Section>

      <Section title="Your choices and rights">
        <p>
          <strong>You can object</strong> to how we use your data for{' '}
          {server ? 'security, visits, errors or improving the game' : 'visits or errors'} at any
          time.
        </p>
        <p>
          To stop {server ? 'visits and what you use' : 'your visits'} being counted in this
          browser, untick this box, here or in <Link to="/settings">Settings</Link>. The game works
          the same.
        </p>
        <UsageSwitch />
        {advertising ? (
          <>
            <p>
              You can change your mind about adverts at any time, here or in Settings. If you're
              under 13, ask a parent or guardian to choose.
            </p>
            <AdSwitch />
          </>
        ) : null}
        <p>
          You can also ask for a copy of your data, or ask us to correct it, delete it, limit how we
          use it or send it to someone else. Email <Contact />. It's free, and we'll answer within
          one month.
        </p>
        <p>
          To delete {server ? 'your account and everything in it' : 'your progress'} yourself,
          choose Delete under Account in <Link to="/settings">Settings</Link>.
          {server ? ' Copies in our backups go within 30 days.' : ''}
        </p>
      </Section>

      <Section title="If you're unhappy">
        <p>
          Tell us at <Contact /> and we'll confirm we have your complaint within 30 days, look into
          it and tell you the outcome. You can also complain to the{' '}
          <a href="https://ico.org.uk/make-a-complaint/">Information Commissioner's Office</a>, the
          UK's data protection regulator.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          If we change how we use your data, we'll update this page and its date. We'll tell you in
          the game before any big change.
        </p>
      </Section>
    </LegalPage>
  )
}
