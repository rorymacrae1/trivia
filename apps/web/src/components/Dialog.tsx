import { useEffect, useRef, type ReactNode } from 'react'
import styles from './Dialog.module.css'

interface Props {
  open: boolean
  onClose: () => void
  titleId: string
  children: ReactNode
}

/** Native modal dialog: traps focus and returns it to the trigger on close. */
export function Dialog({ open, onClose, titleId, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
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
