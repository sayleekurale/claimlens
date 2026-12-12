import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { fetchBySmokerStatus } from '../api/analytics'
import type { CategoryBreakdown } from '../api/types'
import { count, money, moneyCompact, moneyExact, percent } from '../format'
import { useApi } from '../hooks/useApi'
import { ChartCard } from './ChartCard'
import { AXIS, axisTick, GRID, SERIES_1, SERIES_2 } from './chartTheme'
import { DataTable } from './DataTable'
import { niceTicks } from './scale'
import { TooltipBox } from './TooltipBox'

// Colour follows the group, never its position in the response.
const GROUP_COLOR: Record<string, string> = { smoker: SERIES_1, 'non-smoker': SERIES_2 }
const GROUP_LABEL: Record<string, string> = { smoker: 'Smokers', 'non-smoker': 'Non-smokers' }

const colorOf = (category: string) => GROUP_COLOR[category] ?? SERIES_1
const labelOf = (category: string) => GROUP_LABEL[category] ?? category

function GroupTile({ group }: { group: CategoryBreakdown }) {
  return (
    <div className="rounded-md border border-black/10 p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <span className="size-2.5 rounded-full" style={{ backgroundColor: colorOf(group.category) }} aria-hidden />
        {labelOf(group.category)}
      </p>
      <p className="mt-2 text-2xl font-semibold">
        {group.average_claimed === null ? '—' : money(group.average_claimed)}
      </p>
      <p className="text-xs text-ink-muted">average per claim</p>
      <dl className="mt-3 grid grid-cols-2 gap-y-1 text-xs tabular-nums">
        <dt className="text-ink-muted">Claims</dt>
        <dd className="text-right">{count(group.claim_count)}</dd>
        <dt className="text-ink-muted">Total claimed</dt>
        <dd className="text-right">{money(group.total_claimed)}</dd>
        <dt className="text-ink-muted">Share of total</dt>
        <dd className="text-right">{percent(group.share_of_total_pct)}</dd>
      </dl>
    </div>
  )
}

export function SmokerComparisonCard() {
  const state = useApi(fetchBySmokerStatus)

  return (
    <ChartCard
      title="Claims by smoker status"
      subtitle="Average claim, volume and share of total for each group"
      state={state}
      chart={(data) => {
        const ticks = niceTicks(Math.max(0, ...data.categories.map((c) => Number(c.average_claimed ?? 0))))
        return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {data.categories.map((group) => (
              <GroupTile key={group.category} group={group} />
            ))}
          </div>
          <div>
            <p className="mb-1 text-xs text-ink-muted">Average amount per claim</p>
            <ResponsiveContainer width="100%" height={96}>
              <BarChart
                layout="vertical"
                data={data.categories.map((c) => ({ ...c, label: labelOf(c.category), average: Number(c.average_claimed ?? 0) }))}
                margin={{ top: 0, right: 8, bottom: 0, left: 0 }}
              >
                <CartesianGrid horizontal={false} stroke={GRID} />
                <XAxis
                  type="number"
                  tick={axisTick}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={moneyCompact}
                  ticks={ticks}
                  domain={[0, ticks[ticks.length - 1]]}
                />
                <YAxis type="category" dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: AXIS }} width={88} />
                <Tooltip
                  cursor={{ fill: 'rgba(37, 125, 224, 0.06)' }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as (CategoryBreakdown & { label: string }) | undefined
                    if (!active || !row) return null
                    return (
                      <TooltipBox
                        title={row.label}
                        rows={[
                          ['Average claim', row.average_claimed === null ? '—' : moneyExact(row.average_claimed)],
                          ['Claims', count(row.claim_count)],
                          ['Share of total', percent(row.share_of_total_pct)],
                        ]}
                      />
                    )
                  }}
                />
                <Bar dataKey="average" radius={[0, 4, 4, 0]} maxBarSize={24}>
                  {data.categories.map((c) => (
                    <Cell key={c.category} fill={colorOf(c.category)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        )
      }}
      table={(data) => (
        <DataTable
          caption="Claims by smoker status"
          columns={[
            { header: 'Group' },
            { header: 'Claims', align: 'right' },
            { header: 'Total claimed', align: 'right' },
            { header: 'Average claim', align: 'right' },
            { header: 'Share of total', align: 'right' },
          ]}
          rows={data.categories.map((c) => [
            labelOf(c.category),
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
