// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import type { ClaimBreakdown, MonthlyTrends, RegressionInsight } from '../api/types'
import { claimTotals, toCents } from '../dashboard/summary'
import { errorBody, fakeApi, json, type Call } from '../test/fakeApi'
import { stubMatchMedia } from '../test/matchMedia'

const category = (name: string, claims: number, total: string, average: string | null, share: number | null) => ({
  category: name,
  lower_bound: null,
  upper_bound: null,
  claim_count: claims,
  total_claimed: total,
  average_claimed: average,
  share_of_total_pct: share,
})

// Four regions that add up to 2,953 claims and $14,203,348.48 exactly.
const BY_REGION: ClaimBreakdown = {
  dimension: 'region',
  categories: [
    category('northeast', 690, '3210123.45', '4652.35', 22.6),
    category('northwest', 712, '3400000.15', '4775.28', 23.94),
    category('southeast', 821, '4293224.88', '5229.26', 30.23),
    category('southwest', 730, '3300000.00', '4520.55', 23.23),
  ],
}

const BY_SMOKER: ClaimBreakdown = {
  dimension: 'smoker_status',
  categories: [
    category('smoker', 584, '7025411.00', '12029.81', 49.46),
    category('non-smoker', 2369, '7177937.48', '3029.94', 50.54),
  ],
}

const BY_AGE: ClaimBreakdown = {
  dimension: 'age_band',
  categories: [
    { ...category('under 18', 0, '0.00', null, 0), upper_bound: 18 },
    { ...category('18-25', 2953, '14203348.48', '4809.80', 100), lower_bound: 18, upper_bound: 26 },
  ],
}

const BY_BMI: ClaimBreakdown = { dimension: 'bmi_category', categories: [category('normal', 2953, '14203348.48', '4809.80', 100)] }

const TRENDS: MonthlyTrends = {
  months: [
    { month: '2025-12', claim_count: 40, total_claimed: '180000.00', mom_change_pct: null, rolling_3m_avg_claimed: null },
    { month: '2026-01', claim_count: 250, total_claimed: '1210000.00', mom_change_pct: 572.22, rolling_3m_avg_claimed: null },
    { month: '2026-02', claim_count: 260, total_claimed: '1430000.00', mom_change_pct: 18.18, rolling_3m_avg_claimed: '940000.00' },
    { month: '2026-03', claim_count: 30, total_claimed: '150000.00', mom_change_pct: -89.51, rolling_3m_avg_claimed: '930000.00' },
  ],
}

const REGRESSION: RegressionInsight = {
  regression: {
    target: 'annual_charges',
    method: 'ols',
    sample_size: 1337,
    r_squared: 0.7495,
    adjusted_r_squared: 0.7476,
    reference_region: 'northeast',
    coefficients: [
      { term: 'intercept', estimate: -11938.5, std_error: 987.8, p_value: 0 },
      { term: 'smoker', estimate: 23851.2, std_error: 413.1, p_value: 0 },
    ],
  },
  descriptive: {
    smoker_count: 274,
    non_smoker_count: 1063,
    smoker_mean_annual_charges: 32050.23,
    non_smoker_mean_annual_charges: 8434.27,
    smoker_to_non_smoker_mean_charges_ratio: 3.8,
  },
  computed_at: '2026-12-13T09:00:00Z',
}

const FIXTURES: Record<string, unknown> = {
  '/api/v1/analytics/claims/by-region': BY_REGION,
  '/api/v1/analytics/claims/by-smoker-status': BY_SMOKER,
  '/api/v1/analytics/claims/by-age-band': BY_AGE,
  '/api/v1/analytics/claims/by-bmi-category': BY_BMI,
  '/api/v1/analytics/claims/monthly-trends': TRENDS,
  '/api/v1/analytics/regression-insight': REGRESSION,
}

/** Serves the fixtures; `override` can answer a path differently (an error, an empty result). */
function dashboardApi(override: (call: Call) => Response | undefined = () => undefined) {
  return fakeApi('viewer', (call) => override(call) ?? (call.path in FIXTURES ? json(200, FIXTURES[call.path]) : undefined))
}

function openDashboard() {
  window.history.pushState({}, '', '/')
  return render(<App />)
}

const card = (name: string) => screen.getByRole('region', { name })

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.history.pushState({}, '', '/')
})

describe('derived figures', () => {
  it('sums money as exact cents', () => {
    expect(toCents('3210123.45')).toBe(321012345)
    expect(toCents('0.1')).toBe(10)
    expect(toCents('-12.5')).toBe(-1250)
    // Adding the region totals as floating-point numbers would not land on .48 exactly.
    expect(claimTotals(BY_REGION)).toEqual({
      claimCount: 2953,
      totalClaimed: 14203348.48,
      averageClaim: 14203348.48 / 2953,
    })
  })

  it('has no average when there are no claims', () => {
    expect(claimTotals({ dimension: 'region', categories: [category('northeast', 0, '0.00', null, null)] }).averageClaim).toBeNull()
  })
})

describe('headline tiles', () => {
  it('show the totals worked out from the region breakdown', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()

    const tiles = await screen.findByRole('list', { name: 'Headline figures' })
    const items = within(tiles).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Total claims2,953All statuses',
      'Total claimed$14.2M$14,203,348.48',
      'Average claim$4,810Total claimed ÷ claims',
    ])
  })

  it('count up once from zero and end on the exact figures', async () => {
    stubMatchMedia({ reducedMotion: false })
    // Animation frames run only when the test advances them; ordinary timers stay real.
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    try {
      dashboardApi()
      openDashboard()

      const tiles = await screen.findByRole('list', { name: 'Headline figures' })
      const total = () => within(tiles).getAllByRole('listitem')[0].querySelector('.tabular-nums')?.textContent

      // Before the first frame every tile reads zero.
      expect(total()).toBe('0')
      expect(within(tiles).getByText('$0')).toBeTruthy()

      // Part-way through: above zero, below the target.
      act(() => vi.advanceTimersByTime(200))
      const midway = Number(total()?.replace(/,/g, ''))
      expect(midway).toBeGreaterThan(0)
      expect(midway).toBeLessThan(2953)

      // Finished: exactly the real values, and they stay put.
      act(() => vi.advanceTimersByTime(400))
      expect(total()).toBe('2,953')
      expect(within(tiles).getByText('$14.2M')).toBeTruthy()
      expect(within(tiles).getByText('$4,810')).toBeTruthy()
      act(() => vi.advanceTimersByTime(1000))
      expect(total()).toBe('2,953')
    } finally {
      vi.useRealTimers()
    }
  })

  it('show only figures the API can support: no approval or open-claim tiles', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()

    await screen.findByRole('list', { name: 'Headline figures' })
    expect(screen.queryByText(/approv/i)).toBeNull()
    expect(screen.queryByText(/open claims/i)).toBeNull()
  })

  it('share one region request with the region card', async () => {
    stubMatchMedia({ reducedMotion: true })
    const api = dashboardApi()
    openDashboard()

    await screen.findByRole('list', { name: 'Headline figures' })
    expect(api.calls.filter((c) => c.path === '/api/v1/analytics/claims/by-region')).toHaveLength(1)
  })
})

describe('monthly claim trends', () => {
  it('draws hollow points on the partial months only, and explains them in a footnote', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    const { container } = openDashboard()

    const trends = await screen.findByRole('region', { name: 'Monthly claim trends' })
    await waitFor(() => expect(container.querySelectorAll('[data-partial-point="total"]')).toHaveLength(2))

    const points = [...container.querySelectorAll('[data-partial-point="total"]')]
    expect(points.map((p) => p.getAttribute('data-month'))).toEqual(['2025-12', '2026-03'])
    for (const point of points) expect(point.getAttribute('fill')).toBe('var(--surface)')

    const note = within(trends).getByRole('note')
    expect(note.textContent).toContain('Dec 2025 and Mar 2026 are partial months, shown as hollow points')
    // The old alert box is gone.
    expect(within(trends).queryByText(/Partial months:/)).toBeNull()
  })

  it('names the peak among full months, not the partial ones', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()

    const trends = await screen.findByRole('region', { name: 'Monthly claim trends' })
    expect(await within(trends).findByText('Peak: $1.4M in Feb 2026')).toBeTruthy()
  })

  it('switches to a table with every month, partial ones marked, and back', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()
    const user = userEvent.setup()

    const trends = await screen.findByRole('region', { name: 'Monthly claim trends' })
    // The section is there while it loads; the switch appears once the months arrive.
    const views = await within(trends).findByRole('group', { name: 'Monthly claim trends view' })
    await user.click(within(views).getByRole('button', { name: 'Table' }))

    const table = within(trends).getByRole('table', { name: 'Monthly claim trends' })
    const firstCells = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)
    expect(firstCells).toEqual(['Dec 2025 (partial)', 'Jan 2026', 'Feb 2026', 'Mar 2026 (partial)'])
    expect(within(table).getByText('$1,430,000.00')).toBeTruthy()

    await user.click(within(views).getByRole('button', { name: 'Chart' }))
    expect(within(trends).queryByRole('table')).toBeNull()
    expect(within(trends).getByRole('note')).toBeTruthy()
  })

  it('shows the empty state when there are no months', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi((call) => (call.path.endsWith('/monthly-trends') ? json(200, { months: [] }) : undefined))
    openDashboard()

    const trends = await screen.findByRole('region', { name: 'Monthly claim trends' })
    expect(await within(trends).findByText('No claims yet')).toBeTruthy()
    expect(within(trends).queryByRole('group')).toBeNull()
  })
})

describe('breakdown cards', () => {
  it('region: Total and Average switch the figures, and the table shows exact amounts', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()
    const user = userEvent.setup()

    await screen.findByText('Southeast')
    const region = card('Claims by region')
    expect(within(region).getByText('$4.3M')).toBeTruthy()
    expect(within(region).getByText('· 30.2%')).toBeTruthy()

    await user.click(within(region).getByRole('button', { name: 'Average' }))
    expect(within(region).getByText('$5,229')).toBeTruthy()
    expect(within(region).getByText('· 821 claims')).toBeTruthy()

    await user.click(within(region).getByRole('button', { name: 'Table' }))
    const table = within(region).getByRole('table', { name: 'Claims by region' })
    expect(within(table).getByText('$4,293,224.88')).toBeTruthy()
    expect(within(table).getByText('30.23%')).toBeTruthy()
  })

  it('age band: shows each band’s bounds, including an empty band', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()

    await screen.findByText('Southeast')
    const age = card('Claims by age band')
    expect(await within(age).findByText('Age under 18')).toBeTruthy()
    expect(within(age).getByText('Age 18 to under 26')).toBeTruthy()
  })

  it('smoker panel is labelled as claims data, with its toggle and table', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()
    const user = userEvent.setup()

    await screen.findByText('Southeast')
    const smoker = card('Claims by smoker status')
    expect(within(smoker).getByText(/From the claims table/)).toBeTruthy()
    expect((await within(smoker).findAllByText('$12,030')).length).toBeGreaterThan(0)
    expect(within(smoker).getAllByText('$3,030').length).toBeGreaterThan(0)

    await user.click(within(smoker).getByRole('button', { name: 'Table' }))
    expect(within(smoker).getByRole('table', { name: 'Claims by smoker status' })).toBeTruthy()
  })

  it('a failed card shows the error with Try again, and the rest of the page still loads', async () => {
    stubMatchMedia({ reducedMotion: true })
    let failures = 1
    dashboardApi((call) => {
      if (call.path.endsWith('/by-smoker-status') && failures > 0) {
        failures -= 1
        return json(500, errorBody('internal_error', 'Internal server error'))
      }
      return undefined
    })
    openDashboard()
    const user = userEvent.setup()

    const alert = await within(await screen.findByRole('region', { name: 'Claims by smoker status' })).findByRole('alert')
    expect(alert.textContent).toContain('Couldn’t load claims by smoker status')
    expect(await screen.findByRole('list', { name: 'Headline figures' })).toBeTruthy()

    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    // The retried request succeeds: the figures replace the error.
    expect((await within(card('Claims by smoker status')).findAllByText('$12,030')).length).toBeGreaterThan(0)
    expect(within(card('Claims by smoker status')).queryByRole('alert')).toBeNull()
  })
})

describe('medical charges insight', () => {
  it('reads every figure from the API and calls them medical charges, not claims', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi()
    openDashboard()

    const insight = await screen.findByRole('region', { name: 'Medical charges insight' })
    await within(insight).findByText('$32,050')
    expect(within(insight).getByText('$8,434')).toBeTruthy()
    // Once in the stat box, once in the coefficients table under Model details.
    expect(within(insight).getAllByText('+$23,851')).toHaveLength(2)
    expect(within(insight).getByText('0.75')).toBeTruthy()
    expect(within(insight).getByRole('heading', { name: 'Smokers’ medical charges are about 3.8× non-smokers’.' })).toBeTruthy()
    expect(insight.textContent).toContain('not claim amounts, so they differ from the average claims in the smoker panel')
    expect(insight.textContent).not.toMatch(/smokers’ claims/i)
  })

  it('treats a 409 (too little data to fit) as an empty state', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi((call) =>
      call.path.endsWith('/regression-insight') ? json(409, errorBody('insufficient_data', 'Not enough data')) : undefined,
    )
    openDashboard()

    const insight = await screen.findByRole('region', { name: 'Medical charges insight' })
    expect(await within(insight).findByText('Not enough data yet')).toBeTruthy()
    expect(within(insight).queryByRole('alert')).toBeNull()
  })
})

describe('loading', () => {
  it('shows skeletons while the figures load', async () => {
    stubMatchMedia({ reducedMotion: true })
    dashboardApi((call) => (call.path.startsWith('/api/v1/analytics') ? new Promise<Response>(() => {}) as never : undefined))
    openDashboard()

    expect(await screen.findByRole('status', { name: 'Loading headline figures' })).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Loading Monthly claim trends' })).toBeTruthy()
  })
})
