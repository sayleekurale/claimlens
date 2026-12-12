import { useEffect, useState } from 'react'

import { ease } from './easing'
import { DUR_DRAW_MS } from './tokens'
import { useReducedMotion } from './useReducedMotion'

/**
 * Counts from 0 up to `target` once, over --dur-draw with the design's easing, and always ends
 * on exactly `target`. After that first count, a new target is shown straight away. With reduced
 * motion there is no counting: the final value is returned from the start.
 *
 * Returns the number to show; format it (and use tabular numerals) where it is rendered.
 */
export function useCountUp(target: number, duration: number = DUR_DRAW_MS): number {
  const reduced = useReducedMotion()
  const [value, setValue] = useState(0)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (reduced || done || !Number.isFinite(target)) return
    let frame = 0
    let start: number | null = null
    const tick = (now: number) => {
      start ??= now
      const progress = duration > 0 ? (now - start) / duration : 1
      if (progress >= 1) {
        setDone(true)
        return
      }
      setValue(target * ease(progress))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration, reduced, done])

  return reduced || done || !Number.isFinite(target) ? target : value
}
