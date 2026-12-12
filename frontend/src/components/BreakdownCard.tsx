import { useState } from 'react'

import type { CategoryBreakdown, ClaimBreakdown } from '../api/types'
import { count, money, moneyCompact, moneyExact, percent } from '../format'
import type { ApiState } from '../hooks/useApi'
import { useDrawOnce } from '../motion/useDrawOnce'
import { segmentedCompactItem } from '../ui/segmented'
import { SegmentedControl } from '../ui/SegmentedControl'
import { BarRows } from './BarRows'
import { ChartCard } from './ChartCard'
import { DataTable } from './DataTable'

type Metric = 'total' | 'average'

const METRICS = [
  { value: 'total', label: 'Total' },
  { value: 'average', label: 'Average' },
] as const

/** "18.5 to under 25", "under 18.5", "30+", or null for unbanded dimensions. Bounds come from the API. */
function describeBounds({ lower_bound: lower, upper_bound: upper }: CategoryBreakdown, unit: string): string | null {
  if (lower === null && upper === null) return null
  if (lower === null) return `${unit} under ${upper}`
  if (upper === null) return `${unit} ${lower}+`
  return `${unit} ${lower} to under ${upper}`
}

/** "southeast" -> "Southeast", "under 18" -> "Under 18"; the API's category names are lower case. */
const sentenceCase = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

interface BreakdownCardProps {
  title: string
  subtitle: string
  state: ApiState<ClaimBreakdown>
  /** Label for the bounds shown under each category, e.g. "Age" or "BMI". */
  boundsUnit?: string
  className?: string
}

export function BreakdownCard({ title, subtitle, state, boundsUnit, className }: BreakdownCardProps) {
  const [metric, setMetric] = useState<Metric>('total')
  const draw = useDrawOnce()

  return (
    <ChartCard
      className={className}
      title={title}
      subtitle={subtitle}
      state={state}
      empty={(data) =>
        data.categories.every((c) => c.claim_count === 0)
          ? { title: 'No claims yet', message: 'This breakdown fills in as claims are filed.' }
          : null
      }
      actions={
        <SegmentedControl
          label={`${title} measure`}
          options={METRICS}
          value={metric}
          onChange={setMetric}
          itemClassName={segmentedCompactItem}
        />
      }
      chart={(data) => (
        <div>
          <p className="mb-4 text-[13px] text-ink-3">
            {metric === 'total' ? 'Total amount claimed, with its share of all claims' : 'Average amount per claim'}
          </p>
          <BarRows
            {...draw}
            rows={data.categories.map((c) => {
              const average = c.average_claimed === null ? null : Number(c.average_claimed)
              return {
                key: c.category,
                label: sentenceCase(c.category),
                detail: boundsUnit ? (describeBounds(c, boundsUnit) ?? undefined) : undefined,
                value: metric === 'total' ? Number(c.total_claimed) : (average ?? 0),
                display:
                  metric === 'total'
                    ? moneyCompact(Number(c.total_claimed))
                    : average === null
                      ? '—'
                      : money(average),
                extra:
                  metric === 'total'
                    ? `· ${percent(c.share_of_total_pct, 1)}`
                    : `· ${count(c.claim_count)} ${c.claim_count === 1 ? 'claim' : 'claims'}`,
              }
            })}
          />
        </div>
      )}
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
