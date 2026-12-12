import { describe, expect, it } from 'vitest'

import { splitAnswer } from './citations'

describe('splitAnswer', () => {
  it('splits single and grouped markers the way the backend writes them', () => {
    expect(splitAnswer('Report it within 7 days [1]. Police within 24 hours [2, 1].', 2)).toEqual([
      { kind: 'text', text: 'Report it within 7 days ' },
      { kind: 'cite', numbers: [1] },
      { kind: 'text', text: '. Police within 24 hours ' },
      { kind: 'cite', numbers: [2, 1] },
      { kind: 'text', text: '.' },
    ])
  })

  it('leaves a marker that names no citation as plain text', () => {
    expect(splitAnswer('See [3] and [1].', 2)).toEqual([
      { kind: 'text', text: 'See [3] and ' },
      { kind: 'cite', numbers: [1] },
      { kind: 'text', text: '.' },
    ])
  })

  it('returns the answer unchanged when it has no markers', () => {
    expect(splitAnswer('No markers here.', 2)).toEqual([{ kind: 'text', text: 'No markers here.' }])
  })
})
