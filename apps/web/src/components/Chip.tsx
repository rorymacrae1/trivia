import type { HTMLAttributes } from 'react'
import { cx } from './cx'
import styles from './Chip.module.css'

interface Props extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'blue' | 'gold' | 'red' | 'purple'
}

export function Chip({ tone = 'neutral', className, ...rest }: Props) {
  return <span className={cx(styles.chip, styles[tone], className)} {...rest} />
}
