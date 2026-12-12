import { ApiError } from '../api/client'
import { QUESTION_MAX_LENGTH, QUESTION_MIN_LENGTH } from './question'

export type AskFailure =
  /** `retryIn` is the wait from Retry-After, e.g. "about 12 minutes"; null when it can't be read. */
  | { kind: 'rate-limited'; message: string; retryIn: string | null }
  | { kind: 'unavailable'; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'signed-out' }
  | { kind: 'failed'; message: string }

/** "about 12 minutes": rounded up, so the user never comes back too early. */
export function formatWait(seconds: number): string {
  if (seconds < 60) return 'less than a minute'
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 90) return minutes === 1 ? 'about a minute' : `about ${minutes} minutes`
  const hours = Math.ceil(minutes / 60)
  return `about ${hours} hours`
}

const INVALID: Record<string, string> = {
  string_too_short: `Questions need at least ${QUESTION_MIN_LENGTH} characters.`,
  string_too_long: `Questions can be at most ${QUESTION_MAX_LENGTH} characters.`,
}

/** Maps a failed request to text written here. Server messages are never shown as they are. */
export function describeFailure(error: unknown): AskFailure {
  if (!(error instanceof ApiError)) {
    return { kind: 'failed', message: 'Could not reach the assistant. Check your connection and try again.' }
  }
  switch (error.status) {
    case 401:
      // The API client has already tried a refresh and signed the user out.
      return { kind: 'signed-out' }
    case 422: {
      const type = error.fieldErrors?.find((e) => e.field.endsWith('question'))?.type
      return { kind: 'invalid', message: (type && INVALID[type]) ?? 'Check your question and try again.' }
    }
    case 429: {
      const wait = error.retryAfterSeconds
      return {
        kind: 'rate-limited',
        retryIn: wait === undefined ? null : formatWait(wait),
        message:
          wait === undefined
            ? 'You have reached the question limit. Try again later.'
            : `You have reached the question limit. Try again in ${formatWait(wait)}.`,
      }
    }
    case 503:
      return { kind: 'unavailable', message: 'The assistant is temporarily unavailable.' }
    default:
      return { kind: 'failed', message: 'Something went wrong. Try again in a moment.' }
  }
}
