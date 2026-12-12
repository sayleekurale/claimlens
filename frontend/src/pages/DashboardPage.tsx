import { fetchByAgeBand, fetchByBmiCategory, fetchByRegion } from '../api/analytics'
import { AppShell } from '../components/AppShell'
import { BreakdownCard } from '../components/BreakdownCard'
import { MonthlyTrendsCard } from '../components/MonthlyTrendsCard'
import { RegressionCard } from '../components/RegressionCard'
import { SmokerComparisonCard } from '../components/SmokerComparisonCard'

export function DashboardPage() {
  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Claims overview</h1>
        <p className="mt-1 text-sm text-ink-3">
          Every claim in the database, across all statuses. Amounts are the amounts claimed.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <MonthlyTrendsCard className="lg:col-span-2" />
        <BreakdownCard
          title="Claims by region"
          subtitle="Hover a bar for its share of all claimed dollars"
          load={fetchByRegion}
        />
        <SmokerComparisonCard />
        <BreakdownCard
          title="Claims by age band"
          subtitle="Insured person’s age, in whole years"
          load={fetchByAgeBand}
          boundsUnit="age"
        />
        <BreakdownCard
          title="Claims by BMI category"
          subtitle="WHO adult categories"
          load={fetchByBmiCategory}
          boundsUnit="BMI"
        />
        <RegressionCard className="lg:col-span-2" />
      </div>
    </AppShell>
  )
}
