import { describe, expect, it } from 'vitest'

import { niceTicks } from './scale'

describe('niceTicks', () => {
  it('picks round steps that cover the maximum', () => {
    expect(niceTicks(3_632_223.69)).toEqual([0, 1e6, 2e6, 3e6, 4e6])
    expect(niceTicks(4_290_951.81)).toEqual([0, 2e6, 4e6, 6e6])
    expect(niceTicks(12_029.81)).toEqual([0, 5000, 10000, 15000])
    expect(niceTicks(8_795_089.47)).toEqual([0, 2.5e6, 5e6, 7.5e6, 1e7])
  })

  it('does not add an empty step when the maximum sits on a tick', () => {
    expect(niceTicks(4e6)).toEqual([0, 1e6, 2e6, 3e6, 4e6])
  })

  it('handles an all-zero series', () => {
    expect(niceTicks(0)).toEqual([0, 1])
  })
})
