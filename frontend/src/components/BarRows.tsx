import type { ReactNode } from 'react'

export interface BarRow {
  key: string
  label: ReactNode
  /** Secondary line under the label, e.g. the band's bounds. */
  detail?: string
  value: number
  /** The value as shown, e.g. "$3.2M". */
  display: string
  /** Shown after the value in the quieter ink, e.g. "· 24.6%". */
  extra?: string
  color?: string
}

/**
 * The design's bar rows: a label and value above a 10px pill track, filled in proportion to the
 * largest value. The text carries the numbers; the bars are decoration for sighted readers.
 */
interface BarRowsProps {
  rows: BarRow[]
  color?: string
  /** Grow the bars in (see useDrawOnce); false shows them at full width straight away. */
  animate?: boolean
  onDrawn?: () => void
}

export function BarRows({ rows, color = 'var(--chart-health)', animate = false, onDrawn }: BarRowsProps) {
  const max = Math.max(0, ...rows.map((row) => row.value))
  return (
    <ul className="flex flex-col gap-5">
      {rows.map((row, index) => (
        <li key={row.key} className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0">
              <span>{row.label}</span>
              {row.detail && <span className="ml-2 text-[12px] text-ink-3">{row.detail}</span>}
            </span>
            <span className="shrink-0 text-ink-2 tabular-nums">
              {row.display}
              {row.extra && <span className="text-ink-3"> {row.extra}</span>}
            </span>
          </div>
          <div aria-hidden="true" className="h-2.5 rounded-pill bg-surface-2">
            <div
              className={animate ? 'cl-grow h-2.5 rounded-pill' : 'h-2.5 rounded-pill'}
              data-bar={row.key}
              onAnimationEnd={index === 0 ? onDrawn : undefined}
              style={{ width: `${max > 0 ? (row.value / max) * 100 : 0}%`, background: row.color ?? color }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
