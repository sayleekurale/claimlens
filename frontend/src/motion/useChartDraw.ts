import { useCallback, useState } from 'react'

import { DUR_DRAW_MS, EASE_CSS } from './tokens'
import { useReducedMotion } from './useReducedMotion'

export interface ChartDrawProps {
  isAnimationActive: boolean
  animationDuration: number
  animationEasing: typeof EASE_CSS
  onAnimationEnd: () => void
}

/**
 * Props for a chart series (Recharts Bar, Line, Area) so it draws in once, over --dur-draw with
 * the design's easing. Later data changes (a filter, a toggle) update without drawing again, and
 * with reduced motion the chart never animates.
 */
export function useChartDraw(): ChartDrawProps {
  const reduced = useReducedMotion()
  const [drawn, setDrawn] = useState(false)
  const onAnimationEnd = useCallback(() => setDrawn(true), [])
  return {
    isAnimationActive: !reduced && !drawn,
    animationDuration: DUR_DRAW_MS,
    animationEasing: EASE_CSS,
    onAnimationEnd,
  }
}
