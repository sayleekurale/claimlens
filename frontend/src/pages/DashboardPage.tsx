import {
  fetchByAgeBand,
  fetchByBmiCategory,
  fetchByRegion,
  fetchBySmokerStatus,
  fetchMonthlyTrends,
  fetchRegressionInsight,
} from '../api/analytics'
import { AppShell } from '../components/AppShell'
import { BreakdownCard } from '../components/BreakdownCard'
import { MonthlyTrendsCard } from '../components/MonthlyTrendsCard'
import { RegressionCard } from '../components/RegressionCard'
import { SmokerComparisonCard } from '../components/SmokerComparisonCard'
import { HeadlineTiles } from '../dashboard/HeadlineTiles'
import { periodLabel } from '../dashboard/summary'
import { useApi } from '../hooks/useApi'
import { Reveal } from '../motion/Reveal'

export function DashboardPage() {
  // One request per endpoint: the headline tiles and the region card share the region breakdown.
  const byRegion = useApi(fetchByRegion)
  const trends = useApi(fetchMonthlyTrends)
  const bySmoker = useApi(fetchBySmokerStatus)
  const byAgeBand = useApi(fetchByAgeBand)
  const byBmi = useApi(fetchByBmiCategory)
  const regression = useApi(fetchRegressionInsight)

  const period = trends.data ? periodLabel(trends.data.months) : null

  return (
    <AppShell>
      <div className="flex flex-col gap-4 sm:gap-6">
        <Reveal className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[28px] font-semibold tracking-[-0.025em] sm:text-[34px]">Claims overview</h1>
            <p className="mt-1 text-[15px] text-ink-2 sm:text-base">
              Every claim in the database, across all statuses. Amounts are the amounts claimed.
            </p>
          </div>
          {period && <span className="text-[13px] text-ink-3">{period}</span>}
        </Reveal>

        <HeadlineTiles state={byRegion} />

        <Reveal index={3}>
          <MonthlyTrendsCard state={trends} />
        </Reveal>

        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
          <Reveal index={4} className="min-w-0">
            <BreakdownCard
              className="h-full"
              title="Claims by region"
              subtitle="Where the insured person lives"
              state={byRegion}
            />
          </Reveal>
          <Reveal index={5} className="min-w-0">
            <SmokerComparisonCard className="h-full" state={bySmoker} />
          </Reveal>
          <Reveal index={6} className="min-w-0">
            <BreakdownCard
              className="h-full"
              title="Claims by age band"
              subtitle="Insured person’s age, in whole years"
              state={byAgeBand}
              boundsUnit="Age"
            />
          </Reveal>
          <Reveal index={7} className="min-w-0">
            <BreakdownCard
              className="h-full"
              title="Claims by BMI category"
              subtitle="WHO adult categories"
              state={byBmi}
              boundsUnit="BMI"
            />
          </Reveal>
        </div>

        <Reveal index={8}>
          <RegressionCard state={regression} />
        </Reveal>
      </div>
    </AppShell>
  )
}
