import type { ClaimBreakdown, MonthlyTrendPoint } from '../api/types'
import { monthLabel } from '../format'

/**
 * Figures the dashboard works out from API responses. Nothing here is estimated: each value is a
 * sum or ratio of numbers the API returned.
 */

/** "1234.5" or "1234.56" as whole cents, exactly (no floating-point drift across many sums). */
export function toCents(amount: string): number {
  const negative = amount.startsWith('-')
  const [whole, fraction = ''] = (negative ? amount.slice(1) : amount).split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2))
  return negative ? -cents : cents
}

export interface ClaimTotals {
  claimCount: number
  totalClaimed: number
  /** Total claimed ÷ number of claims; null when there are no claims. */
  averageClaim: number | null
}

/**
 * Headline totals from any one breakdown: each covers every claim exactly once (every claim's
 * insured person has a region, an age and so on), across all statuses.
 */
export function claimTotals(breakdown: ClaimBreakdown): ClaimTotals {
  let claimCount = 0
  let cents = 0
  for (const category of breakdown.categories) {
    claimCount += category.claim_count
    cents += toCents(category.total_claimed)
  }
  return {
    claimCount,
    totalClaimed: cents / 100,
    averageClaim: claimCount > 0 ? cents / 100 / claimCount : null,
  }
}

export interface TrendRow extends MonthlyTrendPoint {
  label: string
  total: number
  rolling: number | null
  /** The first and last months: the claim window starts and stops part-way through them. */
  partial: boolean
}

export function trendRows(months: MonthlyTrendPoint[]): TrendRow[] {
  return months.map((m, i) => ({
    ...m,
    label: monthLabel(m.month),
    total: Number(m.total_claimed),
    rolling: m.rolling_3m_avg_claimed === null ? null : Number(m.rolling_3m_avg_claimed),
    partial: months.length > 1 && (i === 0 || i === months.length - 1),
  }))
}

/** The highest full month (partial months are left out, their totals are not comparable). */
export function peakMonth(rows: TrendRow[]): TrendRow | null {
  const full = rows.filter((row) => !row.partial)
  if (full.length === 0) return null
  return full.reduce((best, row) => (row.total > best.total ? row : best))
}

/** "Dec 2025 – Dec 2026", or null with no months. */
export function periodLabel(months: MonthlyTrendPoint[]): string | null {
  if (months.length === 0) return null
  const first = monthLabel(months[0].month)
  const last = monthLabel(months[months.length - 1].month)
  return first === last ? first : `${first} – ${last}`
}
