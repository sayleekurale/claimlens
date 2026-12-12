/**
 * A CSS cubic-bezier timing function in JavaScript, for animations driven from script (counting
 * numbers), so they follow the same curve as the CSS ones.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s
  const sampleY = (s: number) => ((ay * s + by) * s + cy) * s
  const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx

  // Find s with sampleX(s) = x: Newton's method, then bisection if the slope is too flat.
  function solve(x: number): number {
    let s = x
    for (let i = 0; i < 8; i++) {
      const error = sampleX(s) - x
      if (Math.abs(error) < 1e-6) return s
      const slope = slopeX(s)
      if (Math.abs(slope) < 1e-6) break
      s -= error / slope
    }
    let low = 0
    let high = 1
    s = x
    while (high - low > 1e-6) {
      if (sampleX(s) < x) low = s
      else high = s
      s = (low + high) / 2
    }
    return s
  }

  return (t: number) => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    return sampleY(solve(t))
  }
}

/** The design's easing, --ease: cubic-bezier(0.32, 0.72, 0, 1). */
export const ease = cubicBezier(0.32, 0.72, 0, 1)
