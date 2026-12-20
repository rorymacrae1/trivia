import type { ReactNode } from 'react'
import { Card } from './Card'
import styles from './EmptyState.module.css'

interface Props {
  title: string
  body: string
  action?: ReactNode
  level?: 'h1' | 'h2'
  /** Placement from the parent layout, e.g. a grid column. */
  className?: string
}

export function EmptyState({ title, body, action, level: Heading = 'h1', className }: Props) {
  return (
    <Card className={className ? `${styles.empty} ${className}` : styles.empty}>
      <Heading className={styles.title}>{title}</Heading>
      <p className={styles.body}>{body}</p>
      {action}
    </Card>
  )
}
