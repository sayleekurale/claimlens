import { describe, expect, it } from 'vitest'

import { money, monthLabel, pValue, signedMoney, signedPercent, termLabel } from './format'

describe('format', () => {
  it('formats money strings from the API', () => {
    expect(money('3474934.94')).toBe('$3,474,935')
  })

  it('shows coefficient signs', () => {
    expect(signedMoney(23850.95)).toBe('+$23,851')
    expect(signedMoney(-298.08)).toBe('−$298')
  })

  it('floors tiny p-values instead of printing 0', () => {
    expect(pValue(0)).toBe('< 0.001')
    expect(pValue(3.1e-89)).toBe('< 0.001')
    expect(pValue(0.0309585)).toBe('0.031')
  })

  it('formats month labels without time-zone drift', () => {
    expect(monthLabel('2025-12')).toBe('Dec 2025')
    expect(monthLabel('2026-01')).toBe('Jan 2026')
  })

  it('formats month-over-month change', () => {
    expect(signedPercent(60.94)).toBe('+60.94%')
    expect(signedPercent(-11.59)).toBe('−11.59%')
    expect(signedPercent(null)).toBe('—')
  })

  it('labels regression terms', () => {
    expect(termLabel('region[southeast]')).toBe('Region: southeast')
    expect(termLabel('bmi')).toBe('BMI (per point)')
    expect(termLabel('something_new')).toBe('something_new')
  })
})
