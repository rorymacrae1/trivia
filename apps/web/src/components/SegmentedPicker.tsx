import styles from './SegmentedPicker.module.css'

/** One choice of a few, side by side in equal widths. Native radios. */
export function SegmentedPicker<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
}: {
  label: string
  /** Groups the radios: unique on the page. */
  name: string
  options: readonly { id: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className={styles.options} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.id} className={styles.option}>
          <input
            type="radio"
            name={name}
            checked={value === o.id}
            onChange={() => onChange(o.id)}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  )
}
