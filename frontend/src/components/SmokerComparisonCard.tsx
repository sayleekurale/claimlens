import type { CategoryBreakdown, ClaimBreakdown } from '../api/types'
import { count, money, moneyExact, percent } from '../format'
import type { ApiState } from '../hooks/useApi'
import { CountUp } from '../motion/CountUp'
import { useDrawOnce } from '../motion/useDrawOnce'
import { BarRows } from './BarRows'
import { ChartCard } from './ChartCard'
import { SERIES_1, SERIES_2 } from './chartTheme'
import { DataTable } from './DataTable'

// Colour follows the group, never its position in the response.
const GROUP_COLOR: Record<string, string> = { smoker: SERIES_1, 'non-smoker': SERIES_2 }
const GROUP_LABEL: Record<string, string> = { smoker: 'Smokers', 'non-smoker': 'Non-smokers' }

const colorOf = (category: string) => GROUP_COLOR[category] ?? SERIES_1
const labelOf = (category: string) => GROUP_LABEL[category] ?? category

function GroupPanel({ group }: { group: CategoryBreakdown }) {
  return (
    <div className="rounded-[16px] bg-surface-2 p-4">
      <p className="flex items-center gap-2 text-sm text-ink-2">
        <span className="size-2.5 rounded-pill" style={{ backgroundColor: colorOf(group.category) }} aria-hidden="true" />
        {labelOf(group.category)}
      </p>
      <p className="mt-2 text-[32px] leading-[1.1] font-light tracking-[-0.02em]">
        {group.average_claimed === null ? '—' : <CountUp value={Number(group.average_claimed)} format={money} />}
      </p>
      <p className="text-[12px] text-ink-2">average claim</p>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 text-[13px] tabular-nums">
        <dt className="text-ink-3">Claims</dt>
        <dd className="text-right">{count(group.claim_count)}</dd>
        <dt className="text-ink-3">Total claimed</dt>
        <dd className="text-right">{money(group.total_claimed)}</dd>
        <dt className="text-ink-3">Share of total</dt>
        <dd className="text-right">{percent(group.share_of_total_pct, 1)}</dd>
      </dl>
    </div>
  )
}

export function SmokerComparisonCard({ state, className }: { state: ApiState<ClaimBreakdown>; className?: string }) {
  const draw = useDrawOnce()

  return (
    <ChartCard
      className={className}
      title="Claims by smoker status"
      subtitle="From the claims table: average claim amount and volume for each group"
      state={state}
      empty={(data) =>
        data.categories.every((c) => c.claim_count === 0)
          ? { title: 'No claims yet', message: 'The comparison appears once claims are filed.' }
          : null
      }
      chart={(data) => (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {data.categories.map((group) => (
              <GroupPanel key={group.category} group={group} />
            ))}
          </div>
          <div>
            <p className="mb-4 text-[13px] text-ink-3">Average amount per claim</p>
            <BarRows
              {...draw}
              rows={data.categories.map((c) => ({
                key: c.category,
                label: labelOf(c.category),
                value: Number(c.average_claimed ?? 0),
                display: c.average_claimed === null ? '—' : money(c.average_claimed),
                color: colorOf(c.category),
              }))}
            />
          </div>
        </div>
      )}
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
