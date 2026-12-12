// Mirrors backend/app/schemas/auth.py and backend/app/schemas/analytics.py.
// Money arrives as decimal strings; percentages, ratios and model statistics as numbers.

/** viewer is read-only: the dashboard and the assistant, and it cannot change anything. */
export type UserRole = 'admin' | 'analyst' | 'customer' | 'viewer'

export interface User {
  id: number
  email: string
  role: UserRole
}

export interface CategoryBreakdown {
  category: string
  lower_bound: number | null
  upper_bound: number | null
  claim_count: number
  total_claimed: string
  average_claimed: string | null
  share_of_total_pct: number | null
}

export interface ClaimBreakdown {
  dimension: 'region' | 'age_band' | 'bmi_category' | 'smoker_status'
  categories: CategoryBreakdown[]
}

export interface MonthlyTrendPoint {
  month: string
  claim_count: number
  total_claimed: string
  mom_change_pct: number | null
  rolling_3m_avg_claimed: string | null
}

export interface MonthlyTrends {
  months: MonthlyTrendPoint[]
}

export interface RegressionCoefficient {
  term: string
  estimate: number
  std_error: number
  p_value: number
}

export interface RegressionInsight {
  regression: {
    target: 'annual_charges'
    method: 'ols'
    sample_size: number
    r_squared: number
    adjusted_r_squared: number
    reference_region: string
    coefficients: RegressionCoefficient[]
  }
  descriptive: {
    smoker_count: number
    non_smoker_count: number
    smoker_mean_annual_charges: number
    non_smoker_mean_annual_charges: number
    smoker_to_non_smoker_mean_charges_ratio: number
  }
  computed_at: string
}
