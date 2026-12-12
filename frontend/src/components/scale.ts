/** Round axis ticks from 0: steps of 1, 2, 2.5 or 5 × 10ⁿ, about `intervals` of them. */
export function niceTicks(max: number, intervals = 4): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / intervals
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? 10 * magnitude
  const steps = Math.ceil(max / step - 1e-9)
  return Array.from({ length: steps + 1 }, (_, i) => i * step)
}
