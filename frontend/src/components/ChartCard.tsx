import { useState, type ReactNode } from 'react'

import { CardEmpty, CardError, ChartSkeleton } from '../dashboard/CardStates'
import type { ApiState } from '../hooks/useApi'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { segmentedCompactItem } from '../ui/segmented'
import { SegmentedControl } from '../ui/SegmentedControl'

const VIEWS = [
  { value: 'chart', label: 'Chart' },
  { value: 'table', label: 'Table' },
] as const

interface ChartCardProps<T> {
  title: string
  subtitle?: ReactNode
  state: ApiState<T>
  /** Short fact shown beside the controls once data has loaded, e.g. the peak month. */
  aside?: (data: T) => ReactNode
  /** Extra controls next to the Chart/Table switch (rendered only when data is loaded). */
  actions?: ReactNode
  /** When this returns a message, the card shows it instead of the chart and table. */
  empty?: (data: T) => { title: string; message: string } | null
  chart: (data: T) => ReactNode
  table: (data: T) => ReactNode
  className?: string
}

/**
 * A dashboard card with its own loading, empty and error states, so one failed request leaves the
 * rest of the page intact. Every chart keeps a table view with the same numbers.
 */
export function ChartCard<T>({ title, subtitle, state, aside, actions, empty, chart, table, className }: ChartCardProps<T>) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const { data, error, loading, retry } = state
  const emptyMessage = data !== undefined && empty ? empty(data) : null
  const showControls = data !== undefined && !emptyMessage

  return (
    <Card as="section" aria-label={title} className={cx('flex min-w-0 flex-col p-5 sm:p-8', className)}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3 sm:mb-7">
        <div className="min-w-0">
          <h2 className="text-[19px] font-semibold tracking-[-0.01em]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-ink-3">{subtitle}</p>}
        </div>
        {showControls && (
          <div className="flex flex-wrap items-center gap-2">
            {aside && <span className="mr-1 text-[13px] text-ink-3">{aside(data)}</span>}
            {actions}
            <SegmentedControl
              label={`${title} view`}
              options={VIEWS}
              value={view}
              onChange={setView}
              itemClassName={segmentedCompactItem}
            />
          </div>
        )}
      </header>

      <div className="min-w-0 flex-1">
        {loading && data === undefined ? (
          <ChartSkeleton label={title} />
        ) : error ? (
          <CardError what={title.toLowerCase()} error={error} onRetry={retry} />
        ) : emptyMessage ? (
          <CardEmpty {...emptyMessage} />
        ) : data !== undefined ? (
          view === 'chart' ? (
            chart(data)
          ) : (
            table(data)
          )
        ) : null}
      </div>
    </Card>
  )
}
