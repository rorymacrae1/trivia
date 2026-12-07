import type { InputHTMLAttributes } from 'react'
import { Icon } from './Icon'
import styles from './ChoiceChip.module.css'

/** Native checkbox or radio, styled as a pill. */
export function ChoiceChip({
  label,
  ...rest
}: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
    type?: 'checkbox' | 'radio'
  }) {
  return (
    <label className={styles.choice}>
      <input className={styles.input} type="checkbox" {...rest} />
      <span className={styles.face}>
        <span className={styles.tick}>
          <Icon name="check" size={16} />
        </span>
        {label}
      </span>
    </label>
  )
}
