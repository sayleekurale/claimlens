import { useState, type ReactNode } from 'react'

import type { ApiState } from '../hooks/useApi'

interface ChartCardProps<T> {
  title: string
  subtitle?: ReactNode
  state: ApiState<T>
  /** Extra controls next to the chart/table switch (rendered only when data is loaded). */
  actions?: ReactNode
  chart: (data: T) => ReactNode
  table: (data: T) => ReactNode
  className?: string
}

/** Card shell with its own loading and error state, so one failed request leaves the rest intact. */
export function ChartCard<T>({ title, subtitle, state, actions, chart, table, className = '' }: ChartCardProps<T>) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const { data, error, loading, retry } = state

  return (
    <section className={`flex flex-col rounded-lg border border-line bg-surface p-5 shadow-sm ${className}`}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-ink-3">{subtitle}</p>}
        </div>
        {data !== undefined && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            <Segmented
              label={`${title} view`}
              value={view}
              onChange={setView}
              options={[
                { value: 'chart', label: 'Chart' },
                { value: 'table', label: 'Table' },
              ]}
            />
          </div>
        )}
      </header>

      <div className="flex-1">
        {loading && data === undefined ? (
          <div className="h-[260px] animate-pulse rounded-md bg-skeleton" role="status" aria-label={`Loading ${title}`} />
        ) : error ? (
          <div className="flex h-[260px] flex-col items-center justify-center gap-3 rounded-md border border-dashed border-red-300 dark:border-red-800 bg-red-50/50 dark:bg-red-950/30 px-4 text-center" role="alert">
            <p className="text-sm font-medium text-red-800 dark:text-red-200">Couldn’t load this chart</p>
            <p className="text-xs text-red-700 dark:text-red-300">{error.message}</p>
            <button
              type="button"
              onClick={retry}
              className="rounded-md border border-red-300 dark:border-red-800 bg-surface px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              Retry
            </button>
          </div>
        ) : data !== undefined ? (
          view === 'chart' ? chart(data) : table(data)
        ) : null}
      </div>
    </section>
  )
}

interface SegmentedProps<V extends string> {
  label: string
  value: V
  onChange: (value: V) => void
  options: { value: V; label: string }[]
}

export function Segmented<V extends string>({ label, value, onChange, options }: SegmentedProps<V>) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-line bg-canvas p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded px-2.5 py-1 text-xs font-medium ${
            value === option.value ? 'bg-surface text-ink shadow-sm' : 'text-ink-3 hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
