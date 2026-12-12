import { describe, expect, it } from 'vitest'

import { ApiError } from '../api/client'
import { describeFailure, formatWait } from './errors'
import { questionLength } from './question'

describe('formatWait', () => {
  it('rounds up so the user never comes back too early', () => {
    expect(formatWait(20)).toBe('less than a minute')
    expect(formatWait(60)).toBe('about a minute')
    expect(formatWait(661)).toBe('about 12 minutes')
    expect(formatWait(3600)).toBe('about 60 minutes')
    expect(formatWait(43_200)).toBe('about 12 hours')
  })
})

describe('describeFailure', () => {
  it('never passes the server message through', () => {
    const failure = describeFailure(new ApiError(500, 'internal_error', 'Traceback (most recent call last)'))
    expect(failure).toEqual({ kind: 'failed', message: 'Something went wrong. Try again in a moment.' })
  })

  it('says when to retry after a 429, or only "later" when the header is unreadable', () => {
    expect(describeFailure(new ApiError(429, 'too_many_requests', 'x', { retryAfterSeconds: 90 }))).toMatchObject({
      message: 'You have reached the question limit. Try again in about 2 minutes.',
    })
    expect(describeFailure(new ApiError(429, 'too_many_requests', 'x'))).toMatchObject({
      message: 'You have reached the question limit. Try again later.',
    })
  })

  it('treats a network failure as a retryable failure', () => {
    expect(describeFailure(new TypeError('Failed to fetch'))).toMatchObject({ kind: 'failed' })
  })
})

describe('questionLength', () => {
  it('counts like the backend: trimmed, in code points', () => {
    expect(questionLength('  hi  ')).toBe(2)
    expect(questionLength('🚗🚗🚗')).toBe(3)
  })
})
