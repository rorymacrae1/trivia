import type { ElementType, HTMLAttributes } from 'react'
import { cx } from './cx'
import styles from './Card.module.css'

interface Props extends HTMLAttributes<HTMLElement> {
  as?: ElementType
  tone?: 'default' | 'accent' | 'gold'
  open?: boolean
}

export function Card({ as: Tag = 'div', tone = 'default', className, ...rest }: Props) {
  return (
    <Tag className={cx(styles.card, tone !== 'default' && styles[tone], className)} {...rest} />
  )
}
