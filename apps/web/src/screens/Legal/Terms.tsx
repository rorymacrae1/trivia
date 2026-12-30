import { Link } from 'react-router'
import { OPERATOR } from '../../app/operator'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { Contact, LegalPage, List, Section } from './LegalPage'

/** Terms of use (ADR-0023 §5). A draft for a legal adviser to check before launch. */
export function Terms() {
  useDocumentTitle('Terms · Tengle')
  return (
    <LegalPage title="Terms of use">
      <Section title="The game">
        <p>
          Tengle is free to play{OPERATOR.name ? ` and is run by ${OPERATOR.name}` : ''}
          {OPERATOR.address ? `, ${OPERATOR.address}` : ''}. By playing, you agree to these terms.
          Our <Link to="/privacy">privacy notice</Link> explains how we use your data.
        </p>
      </Section>

      <Section title="Playing fair">
        <List>
          <li>Don't use bots or scripts to play, or try to break or overload the game.</li>
          <li>
            Don't choose a player name that is rude or unkind, pretends to be someone else, or gives
            away who you or anyone else is. If another player reports your name, you get a made-up
            one.
          </li>
          <li>We may change a name, remove scores or close an account that breaks these rules.</li>
        </List>
      </Section>

      <Section title="Questions and answers">
        <p>
          Each Top 10 comes from the source and date shown with it. Rankings change and we make
          mistakes, so don't rely on them for anything important. If an answer looks wrong, tell us
          at <Contact />.
        </p>
        <p>
          Many questions use facts from Wikipedia, which we have adapted. Wikipedia's text is
          available under the{' '}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0 licence</a>. The
          source is linked with each question's results.
        </p>
      </Section>

      <Section title="Our responsibility to you">
        <p>
          We try to keep the game running, but we can't promise it will always be available or that
          scores and streaks will never be lost. We may change or stop the game.
        </p>
        <p>
          Nothing in these terms limits rights you have by law, or our responsibility where the law
          doesn't allow us to limit it.
        </p>
      </Section>

      <Section title="Changes and law">
        <p>
          If we change these terms, we'll update this page and its date. UK law applies to them. If
          you live elsewhere, you keep any protection your own country's law gives you.
        </p>
      </Section>
    </LegalPage>
  )
}
