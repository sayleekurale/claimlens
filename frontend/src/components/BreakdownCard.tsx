import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import type { CategoryBreakdown, ClaimBreakdown } from '../api/types'
import { count, moneyCompact, moneyExact, percent, toNumber } from '../format'
import { useApi } from '../hooks/useApi'
import { ChartCard, Segmented } from './ChartCard'
import { AXIS, axisTick, CHART_HEIGHT, GRID, SERIES_1 } from './chartTheme'
import { DataTable } from './DataTable'
import { niceTicks } from './scale'
import { TooltipBox } from './TooltipBox'

type Metric = 'total' | 'average'

interface Row extends CategoryBreakdown {
  total: number
  average: number | null
}

/** "18.5 to under 25", "under 18.5", "30+", or null for unbanded dimensions. Bounds come from the API. */
function describeBounds({ lower_bound: lower, upper_bound: upper }: CategoryBreakdown, unit: string): string | null {
  if (lower === null && upper === null) return null
  if (lower === null) return `${unit} under ${upper}`
  if (upper === null) return `${unit} ${lower}+`
  return `${unit} ${lower} to under ${upper}`
}

interface BreakdownCardProps {
  title: string
  subtitle: string
  load: (signal: AbortSignal) => Promise<ClaimBreakdown>
  /** Label for the bounds in the tooltip, e.g. "Age" or "BMI". */
  boundsUnit?: string
}

export function BreakdownCard({ title, subtitle, load, boundsUnit = '' }: BreakdownCardProps) {
  const state = useApi(load)
  const [metric, setMetric] = useState<Metric>('total')

  const rowsOf = (data: ClaimBreakdown): Row[] =>
    data.categories.map((c) => ({ ...c, total: Number(c.total_claimed), average: toNumber(c.average_claimed) }))

  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      state={state}
      actions={
        <Segmented
          label={`${title} measure`}
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'total', label: 'Total' },
            { value: 'average', label: 'Average' },
          ]}
        />
      }
      chart={(data) => {
        const rows = rowsOf(data)
        const ticks = niceTicks(Math.max(0, ...rows.map((r) => r[metric] ?? 0)))
        return (
        <div>
          <p className="mb-2 text-xs text-ink-muted">
            {metric === 'total' ? 'Total amount claimed' : 'Average amount per claim'}
          </p>
          <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
            <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="category" tick={axisTick} tickLine={false} axisLine={{ stroke: AXIS }} interval={0} />
              <YAxis
                tick={axisTick}
                tickLine={false}
                axisLine={false}
                tickFormatter={moneyCompact}
                width={64}
                ticks={ticks}
                domain={[0, ticks[ticks.length - 1]]}
              />
              <Tooltip
                cursor={{ fill: 'rgba(37, 125, 224, 0.06)' }}
                content={({ active, payload }) => {
                  const row = payload?.[0]?.payload as Row | undefined
                  if (!active || !row) return null
                  const bounds = describeBounds(row, boundsUnit)
                  return (
                    <TooltipBox
                      title={bounds ? `${row.category} (${bounds})` : row.category}
                      rows={[
                        ['Total claimed', moneyExact(row.total_claimed)],
                        ['Claims', count(row.claim_count)],
                        ['Average claim', row.average_claimed === null ? '—' : moneyExact(row.average_claimed)],
                        ['Share of total', percent(row.share_of_total_pct)],
                      ]}
                    />
                  )
                }}
              />
              <Bar dataKey={metric} fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        )
      }}
      table={(data) => (
        <DataTable
          caption={title}
          columns={[
            { header: 'Category' },
            { header: 'Claims', align: 'right' },
            { header: 'Total claimed', align: 'right' },
            { header: 'Average claim', align: 'right' },
            { header: 'Share of total', align: 'right' },
          ]}
          rows={data.categories.map((c) => [
            c.category,
            count(c.claim_count),
            moneyExact(c.total_claimed),
            c.average_claimed === null ? '—' : moneyExact(c.average_claimed),
            percent(c.share_of_total_pct),
          ])}
        />
      )}
    />
  )
}
