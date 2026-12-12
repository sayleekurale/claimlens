import type { ReactNode } from 'react'

import type { ClaimBreakdown } from '../api/types'
import { money, moneyCompact, moneyExact } from '../format'
import type { ApiState } from '../hooks/useApi'
import { CountUp } from '../motion/CountUp'
import { Reveal } from '../motion/Reveal'
import { Card } from '../ui/Card'
import { Skeleton } from '../ui/Skeleton'
import { CardError } from './CardStates'
import { claimTotals } from './summary'

const TILE = 'flex h-full flex-col gap-2 p-4 sm:p-6'
const VALUE = 'text-[34px] leading-[1.1] font-light tracking-[-0.03em] sm:text-[52px]'
const integer = (value: number) => Math.round(value).toLocaleString('en-US')

function Tile({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <Card className={TILE}>
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      <span className={VALUE}>{value}</span>
      <span className="text-[13px] text-ink-3">{note}</span>
    </Card>
  )
}

function TileSkeleton() {
  return (
    <Card className={`${TILE} h-[124px] gap-3.5`}>
      <Skeleton className="h-3 w-[60%]" />
      <Skeleton className="h-[34px] w-[80%]" />
      <Skeleton className="h-2.5 w-[50%]" />
    </Card>
  )
}

const GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-6'
const WIDE_ON_PHONE = 'col-span-2 sm:col-span-1'

/**
 * Headline figures, worked out from the region breakdown (it covers every claim once, across all
 * statuses): number of claims, total claimed, and total ÷ number for the average claim.
 */
export function HeadlineTiles({ state }: { state: ApiState<ClaimBreakdown> }) {
  const { data, error, loading, retry } = state

  if (loading && !data) {
    return (
      <div role="status" aria-label="Loading headline figures" className={GRID}>
        <TileSkeleton />
        <TileSkeleton />
        <div className={WIDE_ON_PHONE}>
          <TileSkeleton />
        </div>
      </div>
    )
  }
  if (error) {
    return (
      <Card className="p-5 sm:p-8">
        <CardError what="the headline figures" error={error} onRetry={retry} />
      </Card>
    )
  }
  if (!data) return null

  const totals = claimTotals(data)
  return (
    <ul aria-label="Headline figures" className={GRID}>
      <Reveal as="li" index={0}>
        <Tile label="Total claims" value={<CountUp value={totals.claimCount} format={integer} />} note="All statuses" />
      </Reveal>
      <Reveal as="li" index={1}>
        <Tile
          label="Total claimed"
          value={<CountUp value={totals.totalClaimed} format={moneyCompact} />}
          note={moneyExact(totals.totalClaimed)}
        />
      </Reveal>
      <Reveal as="li" index={2} className={WIDE_ON_PHONE}>
        <Tile
          label="Average claim"
          value={totals.averageClaim === null ? '—' : <CountUp value={totals.averageClaim} format={money} />}
          note="Total claimed ÷ claims"
        />
      </Reveal>
    </ul>
  )
}
