import type { CSSProperties } from 'react'

import { ANSWER_STEP_MS } from './tokens'

/**
 * Props for step `index` of a gradual reveal: each step fades in once, a beat after the one
 * before. With reduced motion every step shares one short fade and nothing waits.
 */
export function revealStep(index: number, reduced: boolean): { className: string; style?: CSSProperties } {
  if (reduced) return { className: 'cl-fade' }
  return { className: 'cl-step', style: { animationDelay: `${index * ANSWER_STEP_MS}ms` } }
}
