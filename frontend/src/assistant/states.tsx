import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { LogoMark } from '../ui/LogoMark'
import { Skeleton } from '../ui/Skeleton'
import type { AskFailure } from './errors'

export type ShownFailure = Exclude<AskFailure, { kind: 'invalid' | 'signed-out' }>

/** Before the first question: what the assistant is for, and questions to start from. */
export function EmptyState({ examples, onPick }: { examples: string[]; onPick: (question: string) => void }) {
  return (
    <Card className="flex flex-col gap-5 p-6 sm:p-8">
      <div className="mt-2 flex flex-col items-center gap-3 text-center">
        <LogoMark size={44} />
        <h2 className="text-[22px] font-semibold tracking-[-0.02em]">Ask about your policies</h2>
        <p className="text-sm text-ink-2">Plain answers, with the page they came from.</p>
      </div>
      <ul aria-label="Example questions" className="flex flex-col gap-2">
        {examples.map((question) => (
          <li key={question}>
            <button
              type="button"
              onClick={() => onPick(question)}
              className="min-h-[46px] w-full rounded-[14px] border border-line bg-canvas px-4 py-2.5 text-left text-sm text-ink transition-colors duration-(--dur-fast) ease-standard outline-none hover:bg-surface-2 focus-visible:shadow-focus"
            >
              {question}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** The answer's place while the policies are read. */
export function ReadingState() {
  return (
    <div className="flex flex-col gap-3.5">
      <p className="text-sm text-ink-3">Reading the policies…</p>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-[94%]" />
        <Skeleton className="h-3 w-[97%]" />
        <Skeleton className="h-3 w-[62%]" />
      </div>
      <div aria-hidden="true" className="flex gap-2">
        <Skeleton className="h-[34px] w-[170px]" />
        <Skeleton className="h-[34px] w-[140px]" />
      </div>
    </div>
  )
}

function ClockIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="mt-px shrink-0 text-link">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

/** A question that could not be answered: the rate limit, or a failure that can be retried. */
export function FailureState({
  failure,
  retryDisabled,
  onRetry,
}: {
  failure: ShownFailure
  retryDisabled: boolean
  onRetry: () => void
}) {
  if (failure.kind === 'rate-limited') {
    return (
      <div className="flex gap-3.5 rounded-[16px] bg-accent-soft p-5" data-testid="rate-limited">
        <ClockIcon />
        <div>
          <h3 className="text-[17px] font-semibold">
            {failure.retryIn ? `Try again in ${failure.retryIn}` : 'Try again later'}
          </h3>
          <p className="mt-1 text-sm leading-[1.55] text-ink-2">
            You’ve reached the question limit for now. Your question is saved below.
          </p>
        </div>
      </div>
    )
  }

  const unavailable = failure.kind === 'unavailable'
  return (
    <div className="flex flex-col items-start gap-2 rounded-[16px] bg-surface-2 p-5" data-testid="failed">
      <h3 className="text-[17px] font-semibold">{unavailable ? failure.message : 'That didn’t go through'}</h3>
      <p className="text-sm leading-[1.55] text-ink-2">
        {unavailable ? 'This is usually brief. Your question is kept, so you can ask it again.' : failure.message}
      </p>
      <Button variant="secondary" className="mt-1 text-sm font-medium" disabled={retryDisabled} onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}
