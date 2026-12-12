import { cx } from './cx'
import { segmentedItemClass, segmentedTrackClass } from './segmented'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
}

interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group, e.g. "Theme". */
  label: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  className?: string
  itemClassName?: string
}

/** A row of toggle buttons where exactly one is on (aria-pressed marks it). */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
  itemClassName,
}: SegmentedControlProps<T>) {
  return (
    <div role="group" aria-label={label} className={cx(segmentedTrackClass, className)}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={segmentedItemClass(selected, itemClassName)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
