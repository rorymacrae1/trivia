import type { ReactNode } from 'react'
import { Card } from './Card'
import styles from './EmptyState.module.css'

interface Props {
  title: string
  body: string
  action?: ReactNode
  level?: 'h1' | 'h2'
}

export function EmptyState({ title, body, action, level: Heading = 'h1' }: Props) {
  return (
    <Card className={styles.empty}>
      <Heading className={styles.title}>{title}</Heading>
      <p className={styles.body}>{body}</p>
      {action}
    </Card>
  )
}
