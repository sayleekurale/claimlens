// @vitest-environment jsdom
import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubMatchMedia } from '../test/matchMedia'
import { CountUp } from './CountUp'
import { cubicBezier, ease } from './easing'
import { Reveal } from './Reveal'
import { DUR_DRAW_MS, EASE_CSS } from './tokens'
import { useChartDraw } from './useChartDraw'
import { useCountUp } from './useCountUp'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('easing', () => {
  it('is the design curve: starts at 0, ends at 1 and never goes back', () => {
    expect(ease(0)).toBe(0)
    expect(ease(1)).toBe(1)
    let previous = 0
    for (let t = 0.01; t < 1; t += 0.01) {
      const value = ease(t)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
    // A strong ease-out: well past halfway at the midpoint.
    expect(ease(0.5)).toBeGreaterThan(0.8)
  })

  it('solves a known curve: (0,0,1,1) is linear', () => {
    const linear = cubicBezier(0, 0, 1, 1)
    for (const t of [0.1, 0.25, 0.5, 0.9]) expect(linear(t)).toBeCloseTo(t, 5)
  })
})

describe('useCountUp', () => {
  beforeEach(() => {
    stubMatchMedia({ reducedMotion: false })
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  })

  it('counts from 0 and ends on exactly the final value', () => {
    const { result } = renderHook(() => useCountUp(2953))
    expect(result.current).toBe(0)

    act(() => vi.advanceTimersByTime(DUR_DRAW_MS / 2))
    expect(result.current).toBeGreaterThan(0)
    expect(result.current).toBeLessThan(2953)

    act(() => vi.advanceTimersByTime(DUR_DRAW_MS))
    expect(result.current).toBe(2953)
  })

  it('ends exactly on a decimal value, with no rounding drift', () => {
    const { result } = renderHook(() => useCountUp(0.749))
    act(() => vi.advanceTimersByTime(DUR_DRAW_MS * 2))
    expect(result.current).toBe(0.749)
  })

  it('counts once: a later value is shown straight away', () => {
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), { initialProps: { value: 100 } })
    act(() => vi.advanceTimersByTime(DUR_DRAW_MS * 2))
    expect(result.current).toBe(100)

    rerender({ value: 250 })
    expect(result.current).toBe(250)
  })

  it('renders in tabular numerals and formats the final value', () => {
    render(<CountUp value={2953} />)
    act(() => vi.advanceTimersByTime(DUR_DRAW_MS * 2))
    const number = screen.getByText('2,953')
    expect(number.className).toContain('tabular-nums')
  })
})

describe('with reduced motion', () => {
  beforeEach(() => {
    stubMatchMedia({ reducedMotion: true })
  })

  it('shows the final number at once, with no counting', () => {
    const { result } = renderHook(() => useCountUp(2953))
    expect(result.current).toBe(2953)
  })

  it('Reveal only fades, without rising or waiting for its stagger slot', () => {
    render(<Reveal index={3}>Card</Reveal>)
    const element = screen.getByText('Card')
    expect(element.className).toContain('cl-fade')
    expect(element.className).not.toContain('cl-reveal')
  })

  it('charts do not draw in', () => {
    const { result } = renderHook(() => useChartDraw())
    expect(result.current.isAnimationActive).toBe(false)
  })
})

describe('without reduced motion', () => {
  beforeEach(() => {
    stubMatchMedia({ reducedMotion: false })
  })

  it('Reveal rises in, staggered by its index', () => {
    render(<Reveal index={3}>Card</Reveal>)
    const element = screen.getByText('Card')
    expect(element.className).toContain('cl-reveal')
    expect(element.style.getPropertyValue('--reveal-index')).toBe('3')
  })

  it('charts draw in once, with the design timing, then stay still', () => {
    const { result } = renderHook(() => useChartDraw())
    expect(result.current).toMatchObject({ isAnimationActive: true, animationDuration: 400, animationEasing: EASE_CSS })

    act(() => result.current.onAnimationEnd())
    expect(result.current.isAnimationActive).toBe(false)
  })

  it('follows the system setting if it changes while the page is open', () => {
    const media = stubMatchMedia({ reducedMotion: false })
    const { result } = renderHook(() => useChartDraw())
    expect(result.current.isAnimationActive).toBe(true)

    act(() => media.set({ reducedMotion: true }))
    expect(result.current.isAnimationActive).toBe(false)
  })
})
