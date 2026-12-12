import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import type { MonthlyTrends } from '../api/types'
import { count, moneyCompact, moneyExact, signedPercent } from '../format'
import { peakMonth, trendRows, type TrendRow } from '../dashboard/summary'
import type { ApiState } from '../hooks/useApi'
import { useChartDraw, type ChartDrawProps } from '../motion/useChartDraw'
import { ChartCard } from './ChartCard'
import { AXIS, axisTick, GRID, SERIES_1, SERIES_2, SURFACE } from './chartTheme'
import { DataTable } from './DataTable'
import { niceTicks } from './scale'
import { TooltipBox } from './TooltipBox'

/** Only the partial months get a point, drawn hollow; full months are the smooth line alone. */
function partialPoint(color: string, series: string) {
  return function PartialPoint(props: { cx?: number; cy?: number; payload?: TrendRow; index?: number; value?: unknown }) {
    const { cx, cy, payload, value, index } = props
    if (!payload?.partial || cx === undefined || cy === undefined || value === null || value === undefined) {
      return <g key={`${series}-${index}`} />
    }
    return (
      <circle
        key={`${series}-${index}`}
        data-partial-point={series}
        data-month={payload.month}
        cx={cx}
        cy={cy}
        r={4.5}
        stroke={color}
        strokeWidth={2}
        fill={SURFACE}
      />
    )
  }
}

function TrendChart({ rows, draw }: { rows: TrendRow[]; draw: ChartDrawProps }) {
  const ticks = niceTicks(Math.max(0, ...rows.flatMap((r) => [r.total, r.rolling ?? 0])))
  const partial = rows.filter((r) => r.partial)

  return (
    <figure>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2" aria-label="Legend">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="h-[3px] w-4 rounded-pill" style={{ background: SERIES_1 }} />
          Total claimed
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="h-[3px] w-4 rounded-pill" style={{ background: SERIES_2 }} />
          3-month rolling average
        </li>
        {partial.length > 0 && (
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2.5 rounded-pill border-2 border-ink-3" />
            Partial month
          </li>
        )}
      </ul>
      <div className="h-[180px] sm:h-[240px]">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 240 }}>
          <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} minTickGap={20} tickMargin={8} />
            <YAxis
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              tickFormatter={moneyCompact}
              width={52}
              ticks={ticks}
              domain={[0, ticks[ticks.length - 1]]}
            />
            <Tooltip
              cursor={{ stroke: AXIS, strokeWidth: 1 }}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as TrendRow | undefined
                if (!active || !row) return null
                return (
                  <TooltipBox
                    title={row.partial ? `${row.label} (partial month)` : row.label}
                    rows={[
                      ['Total claimed', moneyExact(row.total_claimed)],
                      ['Claims', count(row.claim_count)],
                      ['Change vs previous month', signedPercent(row.mom_change_pct)],
                      ['3-month average', row.rolling_3m_avg_claimed === null ? '—' : moneyExact(row.rolling_3m_avg_claimed)],
                    ]}
                  />
                )
              }}
            />
            <Area
              name="Total claimed"
              type="monotone"
              dataKey="total"
              stroke={SERIES_1}
              strokeWidth={2.5}
              strokeLinecap="round"
              fill={SERIES_1}
              fillOpacity={0.12}
              dot={partialPoint(SERIES_1, 'total')}
              activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }}
              {...draw}
            />
            <Line
              name="3-month rolling average"
              type="monotone"
              dataKey="rolling"
              stroke={SERIES_2}
              strokeWidth={2}
              strokeLinecap="round"
              dot={partialPoint(SERIES_2, 'rolling')}
              activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }}
              connectNulls={false}
              {...draw}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {partial.length > 0 && (
        <figcaption role="note" className="mt-4 text-[12px] leading-[1.5] text-ink-3">
          {partial.map((r) => r.label).join(' and ')} are partial months, shown as hollow points: claims start and stop
          part-way through them, so their lower totals are expected, not a drop.
        </figcaption>
      )}
    </figure>
  )
}

export function MonthlyTrendsCard({ state, className }: { state: ApiState<MonthlyTrends>; className?: string }) {
  // Held here, not in the chart: switching to the table and back must not draw the chart again.
  const draw = useChartDraw()
  return (
    <ChartCard
      className={className}
      title="Monthly claim trends"
      subtitle="Total amount claimed per incident month, with a trailing 3-month average"
      state={state}
      empty={({ months }) =>
        months.length === 0 ? { title: 'No claims yet', message: 'Monthly totals appear once claims are filed.' } : null
      }
      aside={({ months }) => {
        const peak = peakMonth(trendRows(months))
        return peak ? `Peak: ${moneyCompact(peak.total)} in ${peak.label}` : null
      }}
      chart={({ months }) => <TrendChart rows={trendRows(months)} draw={draw} />}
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
          rows={trendRows(months).map((r) => [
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
