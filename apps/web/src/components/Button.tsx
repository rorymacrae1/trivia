import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Link, type LinkProps } from 'react-router'
import { cx } from './cx'
import styles from './Button.module.css'

type Variant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger' | 'light'

interface Shared {
  variant?: Variant
  size?: 'md' | 'lg'
  fullWidth?: boolean
}

const classes = ({ variant = 'primary', size = 'md', fullWidth }: Shared, extra?: string) =>
  cx(styles.button, styles[variant], size === 'lg' && styles.lg, fullWidth && styles.full, extra)

export function Button({
  variant,
  size,
  fullWidth,
  className,
  type = 'button',
  ...rest
}: Shared & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  return (
    <button type={type} className={classes({ variant, size, fullWidth }, className)} {...rest} />
  )
}

export function LinkButton({
  variant,
  size,
  fullWidth,
  className,
  children,
  ...rest
}: Shared & LinkProps & { children: ReactNode }) {
  return (
    <Link className={classes({ variant, size, fullWidth }, className)} {...rest}>
      {children}
    </Link>
  )
}
