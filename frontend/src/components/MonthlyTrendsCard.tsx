import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { fetchMonthlyTrends } from '../api/analytics'
import type { MonthlyTrendPoint } from '../api/types'
import { count, moneyCompact, moneyExact, monthLabel, signedPercent, toNumber } from '../format'
import { useApi } from '../hooks/useApi'
import { ChartCard } from './ChartCard'
import { AXIS, axisTick, CHART_HEIGHT, GRID, SERIES_1, SERIES_2, SURFACE } from './chartTheme'
import { DataTable } from './DataTable'
import { niceTicks } from './scale'
import { TooltipBox } from './TooltipBox'

interface Row extends MonthlyTrendPoint {
  label: string
  total: number
  rolling: number | null
  partial: boolean
}

// The API's months run from the first incident to the last, so the two ends usually cover only
// part of a month: the claim window starts and stops mid-month.
function toRows(months: MonthlyTrendPoint[]): Row[] {
  return months.map((m, i) => ({
    ...m,
    label: monthLabel(m.month),
    total: Number(m.total_claimed),
    rolling: toNumber(m.rolling_3m_avg_claimed),
    partial: months.length > 1 && (i === 0 || i === months.length - 1),
  }))
}

/** A 2px surface ring around every point; partial months are drawn hollow. */
function pointRenderer(color: string) {
  return function Point(props: { cx?: number; cy?: number; payload?: Row; index?: number; value?: number | null }) {
    const { cx, cy, payload, value } = props
    if (cx === undefined || cy === undefined || value === null || value === undefined) return <g key={props.index} />
    return (
      <circle
        key={props.index}
        cx={cx}
        cy={cy}
        r={4}
        stroke={payload?.partial ? color : SURFACE}
        strokeWidth={2}
        fill={payload?.partial ? SURFACE : color}
      />
    )
  }
}

export function MonthlyTrendsCard({ className }: { className?: string }) {
  const state = useApi(fetchMonthlyTrends)

  return (
    <ChartCard
      className={className}
      title="Monthly claim trends"
      subtitle="Total amount claimed per incident month, with a trailing 3-month average"
      state={state}
      chart={({ months }) => {
        const rows = toRows(months)
        const partial = rows.filter((r) => r.partial)
        const ticks = niceTicks(Math.max(0, ...rows.flatMap((r) => [r.total, r.rolling ?? 0])))
        return (
          <div>
            {partial.length > 0 && (
              <p className="mb-3 rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-100" role="note">
                <span className="font-semibold">Partial months: </span>
                {partial.map((r) => r.label).join(' and ')} cover only part of the month, because claims start and stop
                part-way through them. Their lower totals, and the month-over-month swings into them, are expected,
                not a data error. They are drawn as hollow points.
              </p>
            )}
            <ResponsiveContainer width="100%" height={CHART_HEIGHT + 20}>
              <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: AXIS }} minTickGap={16} />
                <YAxis
                  tick={axisTick}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={moneyCompact}
                  width={64}
                  ticks={ticks}
                  domain={[0, ticks[ticks.length - 1]]}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  height={28}
                  iconType="plainline"
                  itemSorter={(item) => (item.dataKey === 'total' ? 0 : 1)}
                  formatter={(value: string) => <span className="text-xs text-ink-3">{value}</span>}
                />
                <Tooltip
                  cursor={{ stroke: AXIS, strokeWidth: 1 }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as Row | undefined
                    if (!active || !row) return null
                    return (
                      <TooltipBox
                        title={row.label}
                        rows={[
                          ['Total claimed', moneyExact(row.total_claimed)],
                          ['Claims', count(row.claim_count)],
                          ['Change vs previous month', signedPercent(row.mom_change_pct)],
                          ['3-month average', row.rolling_3m_avg_claimed === null ? '—' : moneyExact(row.rolling_3m_avg_claimed)],
                        ]}
                        note={row.partial ? 'Partial month: covers only part of the calendar month.' : undefined}
                      />
                    )
                  }}
                />
                <Line
                  name="Total claimed"
                  type="linear"
                  dataKey="total"
                  stroke={SERIES_1}
                  strokeWidth={2}
                  dot={pointRenderer(SERIES_1)}
                  activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
                <Line
                  name="3-month rolling average"
                  type="linear"
                  dataKey="rolling"
                  stroke={SERIES_2}
                  strokeWidth={2}
                  dot={pointRenderer(SERIES_2)}
                  activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )
      }}
      table={({ months }) => (
        <DataTable
          caption="Monthly claim trends"
          columns={[
            { header: 'Month' },
            { header: 'Claims', align: 'right' },
            { header: 'Total claimed', align: 'right' },
            { header: 'Change vs previous', align: 'right' },
            { header: '3-month average', align: 'right' },
          ]}
          rows={toRows(months).map((r) => [
            r.partial ? `${r.label} (partial)` : r.label,
            count(r.claim_count),
            moneyExact(r.total_claimed),
            signedPercent(r.mom_change_pct),
            r.rolling_3m_avg_claimed === null ? '—' : moneyExact(r.rolling_3m_avg_claimed),
          ])}
        />
      )}
    />
  )
}
