import { useEffect, useRef, type ReactNode } from 'react'
import { useScrollLock } from '../hooks/useScrollLock'
import styles from './Dialog.module.css'

interface Props {
  open: boolean
  onClose: () => void
  titleId: string
  children: ReactNode
}

/** Native modal dialog: traps focus, returns it to the trigger on close and keeps the page behind it still. */
export function Dialog({ open, onClose, titleId, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useScrollLock(open)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby={titleId} onClose={onClose}>
      {children}
    </dialog>
  )
}
