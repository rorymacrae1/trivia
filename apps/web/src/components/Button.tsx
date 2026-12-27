import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react'
import { Link, type LinkProps } from 'react-router'
import { useOnline } from '../hooks/useOnline'
import { cx } from './cx'
import styles from './Button.module.css'

type Variant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger' | 'light'

interface Shared {
  variant?: Variant
  size?: 'md' | 'lg'
  fullWidth?: boolean
  /** It starts or leads to a round: switched off while the game can't be reached. */
  needsConnection?: boolean
}

const classes = ({ variant = 'primary', size = 'md', fullWidth }: Shared, extra?: string) =>
  cx(styles.button, styles[variant], size === 'lg' && styles.lg, fullWidth && styles.full, extra)

export function Button({
  variant,
  size,
  fullWidth,
  className,
  type = 'button',
  needsConnection = false,
  disabled,
  ...rest
}: Shared & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  const off = !useOnline() && needsConnection
  return (
    <button
      type={type}
      className={classes({ variant, size, fullWidth }, cx(off && styles.off, className))}
      disabled={disabled || off}
      {...rest}
    />
  )
}

export function LinkButton({
  variant,
  size,
  fullWidth,
  className,
  children,
  needsConnection = false,
  onClick,
  ...rest
}: Shared & LinkProps & { children: ReactNode }) {
  const off = !useOnline() && needsConnection
  // Still the same link underneath, so the focus stays on it when the connection comes and goes.
  const refuse = (e: MouseEvent<HTMLAnchorElement>) => e.preventDefault()
  return (
    <Link
      className={classes({ variant, size, fullWidth }, cx(off && styles.off, className))}
      {...rest}
      onClick={off ? refuse : onClick}
      aria-disabled={off || undefined}
    >
      {children}
    </Link>
  )
}
