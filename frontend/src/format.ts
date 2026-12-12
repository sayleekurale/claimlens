// Display formatting only. Every number shown comes from the API; nothing here derives new figures.
// Amounts are US dollars: the source dataset (Medical Cost Personal Datasets) is US insurance data.

const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
const usdCompact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
})
const integer = new Intl.NumberFormat('en-US')

export const toNumber = (value: string | number | null): number | null =>
  value === null ? null : Number(value)

export const money = (value: string | number) => usd0.format(Number(value))
export const moneyExact = (value: string | number) => usd2.format(Number(value))
export const moneyCompact = (value: number) => usdCompact.format(value)
export const count = (value: number) => integer.format(value)

/** A coefficient: sign always shown, whole dollars. */
export const signedMoney = (value: number) => (value >= 0 ? '+' : '−') + usd0.format(Math.abs(value))

export const percent = (value: number | null, digits = 2) =>
  value === null ? '—' : `${value.toFixed(digits)}%`

export const signedPercent = (value: number | null) =>
  value === null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`

export function pValue(value: number): string {
  if (value < 0.001) return '< 0.001'
  return value.toFixed(3)
}

/** "2026-03" -> "Mar 2026" */
export function monthLabel(month: string): string {
  const [year, m] = month.split('-').map(Number)
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Regression terms as people read them: "region[southeast]" -> "Region: southeast". */
export function termLabel(term: string): string {
  const region = /^region\[(.+)\]$/.exec(term)
  if (region) return `Region: ${region[1]}`
  const names: Record<string, string> = {
    intercept: 'Intercept',
    age: 'Age (per year)',
    bmi: 'BMI (per point)',
    smoker: 'Smoker',
  }
  return names[term] ?? term
}
