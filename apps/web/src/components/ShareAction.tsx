import { useShare, type ShareKind } from '../hooks/useShare'
import { Button } from './Button'
import styles from './ShareAction.module.css'

interface Props {
  text: string
  title: string
  /** Show the text when sharing and copying both fail (the caller doesn't already preview it). */
  revealOnFailure?: boolean
  variant?: 'gold' | 'secondary'
  label?: string
  /** What the share is counted as (ADR-0034). Null: not a score, so not counted. */
  kind?: ShareKind | null
}

export function ShareAction({
  text,
  title,
  revealOnFailure = false,
  variant = 'gold',
  label = 'Share result',
  kind = 'text',
}: Props) {
  const { share, status, failed } = useShare(text, title, kind)
  return (
    <div className={styles.share}>
      <Button size="lg" variant={variant} onClick={share}>
        {label}
      </Button>
      <p className={styles.status} role="status">
        {status}
      </p>
      {revealOnFailure && failed ? (
        <pre className={styles.text} aria-label="Share text">
          {text}
        </pre>
      ) : null}
    </div>
  )
}
