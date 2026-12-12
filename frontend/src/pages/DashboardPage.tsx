import { fetchByAgeBand, fetchByBmiCategory, fetchByRegion } from '../api/analytics'
import { useAuth } from '../auth/context'
import { BreakdownCard } from '../components/BreakdownCard'
import { MonthlyTrendsCard } from '../components/MonthlyTrendsCard'
import { RegressionCard } from '../components/RegressionCard'
import { SmokerComparisonCard } from '../components/SmokerComparisonCard'

export function DashboardPage() {
  const { state, logout } = useAuth()
  const user = state.status === 'signed-in' ? state.user : null

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-black/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-baseline gap-3">
            <span className="text-sm font-semibold tracking-wide text-series-1 uppercase">ClaimLens</span>
            <span className="hidden text-sm text-ink-muted sm:inline">Claims analytics</span>
          </div>
          {user && (
            <div className="flex items-center gap-3 text-sm">
              <span className="hidden truncate text-ink-muted md:inline">{user.email}</span>
              <span className="rounded-full bg-series-1/10 px-2 py-0.5 text-xs font-medium text-[#1b64be] capitalize">
                {user.role}
              </span>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-md border border-black/15 px-3 py-1.5 text-xs font-medium hover:bg-black/5"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-6">
          <h1 className="text-xl font-semibold">Claims overview</h1>
          <p className="mt-1 text-sm text-ink-muted">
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
      </main>
    </div>
  )
}
