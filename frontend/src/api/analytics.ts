import { api } from '.'
import type { ClaimBreakdown, MonthlyTrends, RegressionInsight, User } from './types'

const ANALYTICS = '/api/v1/analytics'

// Module-level functions, so components can pass them to useApi as stable references.
export const fetchMe = (signal?: AbortSignal) => api.get<User>('/api/v1/auth/me', signal)
export const fetchByRegion = (signal?: AbortSignal) =>
  api.get<ClaimBreakdown>(`${ANALYTICS}/claims/by-region`, signal)
export const fetchByAgeBand = (signal?: AbortSignal) =>
  api.get<ClaimBreakdown>(`${ANALYTICS}/claims/by-age-band`, signal)
export const fetchByBmiCategory = (signal?: AbortSignal) =>
  api.get<ClaimBreakdown>(`${ANALYTICS}/claims/by-bmi-category`, signal)
export const fetchBySmokerStatus = (signal?: AbortSignal) =>
  api.get<ClaimBreakdown>(`${ANALYTICS}/claims/by-smoker-status`, signal)
export const fetchMonthlyTrends = (signal?: AbortSignal) =>
  api.get<MonthlyTrends>(`${ANALYTICS}/claims/monthly-trends`, signal)
export const fetchRegressionInsight = (signal?: AbortSignal) =>
  api.get<RegressionInsight>(`${ANALYTICS}/regression-insight`, signal)
