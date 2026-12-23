import type { InputHTMLAttributes } from 'react'
import { CategoryIcon, categoryColour } from './CategoryIcon'
import { cx } from './cx'
import { Icon } from './Icon'
import styles from './ChoiceChip.module.css'

/** Native checkbox or radio, styled as a pill. */
export function ChoiceChip({
  label,
  category,
  ...rest
}: {
  label: string
  /** A category id: the chip carries its icon, and its colour once chosen. */
  category?: string
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
    type?: 'checkbox' | 'radio'
  }) {
  return (
    <label
      className={cx(styles.choice, category !== undefined && styles.category)}
      style={category === undefined ? undefined : categoryColour(category)}
    >
      <input className={styles.input} type="checkbox" {...rest} />
      <span className={styles.face}>
        <span className={styles.tick}>
          <Icon name="check" size={16} />
        </span>
        {category === undefined ? null : <CategoryIcon id={category} />}
        {label}
      </span>
    </label>
  )
}
