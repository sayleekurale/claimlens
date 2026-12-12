import type { ReactNode } from 'react'

import { ApiError } from '../api'
import type { RegressionInsight } from '../api/types'
import { count, money, pValue, signedMoney, termLabel } from '../format'
import { CardEmpty, CardError, ChartSkeleton } from '../dashboard/CardStates'
import type { ApiState } from '../hooks/useApi'
import { CountUp } from '../motion/CountUp'
import { useDrawOnce } from '../motion/useDrawOnce'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { DataTable } from './DataTable'

const twoDecimals = (value: number) => value.toFixed(2)

function MeanRow({ label, value, max, color, animate, onDrawn }: {
  label: string
  value: number
  max: number
  color: string
  animate: boolean
  onDrawn?: () => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-ink-2">{label}</span>
        <span className="text-[26px] font-light tracking-[-0.02em] sm:text-[32px]">
          <CountUp value={value} format={money} />
        </span>
      </div>
      <div aria-hidden="true" className="h-2.5 rounded-pill bg-surface-2">
        <div
          className={cx('h-2.5 rounded-pill', animate && 'cl-grow')}
          style={{ width: `${max > 0 ? (value / max) * 100 : 0}%`, background: color }}
          onAnimationEnd={onDrawn}
        />
      </div>
    </div>
  )
}

function StatBox({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="flex-1 basis-0 rounded-[16px] bg-surface-2 px-4 py-3.5">
      <div className="text-[22px]">{value}</div>
      <div className="text-[12px] text-ink-2">{label}</div>
    </div>
  )
}

function Insight({ data, draw }: { data: RegressionInsight; draw: ReturnType<typeof useDrawOnce> }) {
  const { regression, descriptive } = data
  const smokerTerm = regression.coefficients.find((c) => c.term === 'smoker')
  const ratio = descriptive.smoker_to_non_smoker_mean_charges_ratio
  const smokerMean = descriptive.smoker_mean_annual_charges
  const nonSmokerMean = descriptive.non_smoker_mean_annual_charges
  const max = Math.max(smokerMean, nonSmokerMean)

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-7 sm:gap-14">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-4 sm:flex-[1_1_420px]">
          <span className="text-[12px] font-semibold tracking-[0.06em] text-link uppercase">
            Insight · medical charges
          </span>
          <h2 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.02em] sm:text-[30px]">
            Smokers’ medical charges are about {ratio.toFixed(1)}× non-smokers’.
          </h2>
          <p className="text-base leading-[1.55] text-ink-2">
            {smokerTerm
              ? `With age, BMI and region held equal, a smoker’s annual medical charges are still about ${signedMoney(smokerTerm.estimate).replace('+', '')} higher. `
              : ''}
            These are the annual medical charges of the {count(regression.sample_size)} insured people in the source
            dataset, not claim amounts, so they differ from the average claims in the smoker panel above.
          </p>
        </div>

        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-5 sm:flex-[1_1_420px]">
          <MeanRow
            label={`Non-smokers’ mean (${count(descriptive.non_smoker_count)} people)`}
            value={nonSmokerMean}
            max={max}
            color="var(--line-strong)"
            animate={draw.animate}
          />
          <MeanRow
            label={`Smokers’ mean (${count(descriptive.smoker_count)} people)`}
            value={smokerMean}
            max={max}
            color="var(--chart-health)"
            animate={draw.animate}
            onDrawn={draw.onDrawn}
          />
          <div className="flex gap-3">
            {smokerTerm && (
              <StatBox
                value={<CountUp value={smokerTerm.estimate} format={signedMoney} />}
                label="Adjusted effect of smoking on annual medical charges"
              />
            )}
            <StatBox
              value={<CountUp value={regression.r_squared} format={twoDecimals} />}
              label="R²: share of the variation in medical charges explained"
            />
          </div>
        </div>
      </div>

      <details className="group rounded-[16px] border border-line px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium text-ink-2 marker:text-ink-3">Model details</summary>
        <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_2fr]">
          <dl className="grid h-fit grid-cols-[1fr_auto] gap-y-1.5 text-[13px] tabular-nums">
            <dt className="text-ink-3">Model</dt>
            <dd className="text-right">{regression.method.toUpperCase()}, annual medical charges</dd>
            <dt className="text-ink-3">Insured people</dt>
            <dd className="text-right">{count(regression.sample_size)}</dd>
            <dt className="text-ink-3">R²</dt>
            <dd className="text-right">{regression.r_squared.toFixed(3)}</dd>
            <dt className="text-ink-3">Adjusted R²</dt>
            <dd className="text-right">{regression.adjusted_r_squared.toFixed(3)}</dd>
            <dt className="text-ink-3">Smoker / non-smoker mean</dt>
            <dd className="text-right">{ratio.toFixed(2)}×</dd>
            <dt className="text-ink-3">Computed</dt>
            <dd className="text-right">{new Date(data.computed_at).toLocaleString()}</dd>
          </dl>
          <div className="min-w-0">
            <p className="mb-2 text-[13px] text-ink-3">
              annual_charges ~ age + bmi + smoker + region. Dollars of annual medical charges per unit; region terms
              are relative to {regression.reference_region}.
            </p>
            <DataTable
              caption="Regression coefficients"
              columns={[{ header: 'Term' }, { header: 'Estimate', align: 'right' }, { header: 'p-value', align: 'right' }]}
              rows={regression.coefficients.map((c) => [termLabel(c.term), signedMoney(c.estimate), pValue(c.p_value)])}
            />
          </div>
        </div>
      </details>
    </div>
  )
}

export function RegressionCard({ state, className }: { state: ApiState<RegressionInsight>; className?: string }) {
  const { data, error, loading, retry } = state
  const draw = useDrawOnce()
  // 409: too few insured people to fit the model yet. That is an empty state, not a failure.
  const notEnoughData = error instanceof ApiError && error.status === 409

  return (
    <Card as="section" aria-label="Medical charges insight" className={cx('min-w-0 p-6 sm:p-10', className)}>
      {loading && !data ? (
        <ChartSkeleton label="the medical charges insight" height="h-[200px]" />
      ) : notEnoughData ? (
        <CardEmpty title="Not enough data yet" message="The model needs more insured people before it can be fitted." />
      ) : error ? (
        <CardError what="the medical charges insight" error={error} onRetry={retry} />
      ) : data ? (
        <Insight data={data} draw={draw} />
      ) : null}
    </Card>
  )
}
