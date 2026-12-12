import { fetchRegressionInsight } from '../api/analytics'
import type { RegressionInsight } from '../api/types'
import { count, money, pValue, signedMoney, termLabel } from '../format'
import { useApi } from '../hooks/useApi'
import { DataTable } from './DataTable'

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">{label}</p>
      <p className="mt-1 text-4xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

function Insight({ data }: { data: RegressionInsight }) {
  const { regression, descriptive } = data
  const smokerTerm = regression.coefficients.find((c) => c.term === 'smoker')

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-5 lg:col-span-3">
        <Stat
          label="R²"
          value={regression.r_squared.toFixed(3)}
          hint={`Explains ${(regression.r_squared * 100).toFixed(1)}% of the variation in annual charges`}
        />
        <Stat label="Adjusted R²" value={regression.adjusted_r_squared.toFixed(3)} />
        <dl className="grid grid-cols-2 gap-y-1 border-t border-line pt-3 text-xs">
          <dt className="text-ink-3">Insured people</dt>
          <dd className="text-right tabular-nums">{count(regression.sample_size)}</dd>
          <dt className="text-ink-3">Method</dt>
          <dd className="text-right">{regression.method.toUpperCase()}</dd>
          <dt className="text-ink-3">Computed</dt>
          <dd className="text-right">{new Date(data.computed_at).toLocaleString()}</dd>
        </dl>
      </div>

      <div className="lg:col-span-6">
        <h3 className="mb-1 text-sm font-semibold">Model coefficients</h3>
        <p className="mb-2 text-xs text-ink-3">
          annual_charges ~ age + bmi + smoker + region. Dollars of annual charges per unit; region terms are
          relative to {regression.reference_region}.
        </p>
        <DataTable
          caption="Regression coefficients"
          columns={[{ header: 'Term' }, { header: 'Estimate', align: 'right' }, { header: 'p-value', align: 'right' }]}
          rows={regression.coefficients.map((c) => [termLabel(c.term), signedMoney(c.estimate), pValue(c.p_value)])}
        />
      </div>

      <aside className="rounded-md border border-line bg-canvas p-4 lg:col-span-3" aria-label="Smoker cost ratio">
        <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">Smoker cost ratio</p>
        <p className="mt-0.5 text-xs text-ink-3">Descriptive statistic, not a model output</p>
        <p className="mt-3 text-4xl font-semibold tabular-nums">
          {descriptive.smoker_to_non_smoker_mean_charges_ratio.toFixed(2)}×
        </p>
        <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 text-xs tabular-nums">
          <dt className="text-ink-3">Smokers’ mean ({count(descriptive.smoker_count)})</dt>
          <dd className="text-right">{money(descriptive.smoker_mean_annual_charges)}</dd>
          <dt className="text-ink-3">Non-smokers’ mean ({count(descriptive.non_smoker_count)})</dt>
          <dd className="text-right">{money(descriptive.non_smoker_mean_annual_charges)}</dd>
        </dl>
        <p className="mt-3 border-t border-line pt-3 text-xs text-ink">
          This compares raw group averages; the model’s smoker coefficient
          {smokerTerm ? ` (${signedMoney(smokerTerm.estimate)})` : ''} is the extra cost with age, BMI and region
          held equal, so the two are different numbers.
        </p>
      </aside>
    </div>
  )
}

export function RegressionCard({ className = '' }: { className?: string }) {
  const { data, error, loading, retry } = useApi(fetchRegressionInsight)

  return (
    <section className={`rounded-lg border border-line bg-surface p-5 shadow-sm ${className}`}>
      <header className="mb-5">
        <h2 className="text-base font-semibold">Regression insight</h2>
        <p className="mt-0.5 text-sm text-ink-3">
          What drives annual charges? A linear model refitted on every request from the insured-person data.
        </p>
      </header>
      {loading && !data ? (
        <div className="h-64 animate-pulse rounded-md bg-skeleton" role="status" aria-label="Loading regression insight" />
      ) : error ? (
        <div className="flex h-48 flex-col items-center justify-center gap-3 rounded-md border border-dashed border-red-300 dark:border-red-800 bg-red-50/50 dark:bg-red-950/30 px-4 text-center" role="alert">
          <p className="text-sm font-medium text-red-800 dark:text-red-200">Couldn’t load the regression insight</p>
          <p className="text-xs text-red-700 dark:text-red-300">{error.message}</p>
          <button
            type="button"
            onClick={retry}
            className="rounded-md border border-red-300 dark:border-red-800 bg-surface px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            Retry
          </button>
        </div>
      ) : data ? (
        <Insight data={data} />
      ) : null}
    </section>
  )
}
