import { useEffect, useRef, type ReactNode } from 'react'
import { useScrollLock } from '../hooks/useScrollLock'
import { cx } from './cx'
import styles from './Dialog.module.css'

interface Props {
  open: boolean
  onClose: () => void
  titleId: string
  className?: string | undefined
  children: ReactNode
}

/** Native modal dialog: traps focus, returns it to the trigger on close and keeps the page behind it still. */
export function Dialog({ open, onClose, titleId, className, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useScrollLock(open)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className={cx(styles.dialog, className)}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      {children}
    </dialog>
  )
}
