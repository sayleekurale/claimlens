import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

import { askAssistant, type AskResponse } from '../api/assistant'
import { AnswerCard } from '../assistant/AnswerCard'
import { describeFailure } from '../assistant/errors'
import { EXAMPLE_QUESTIONS, QUESTION_MAX_LENGTH, QUESTION_MIN_LENGTH, questionLength } from '../assistant/question'
import { EmptyState, FailureState, ReadingState, type ShownFailure } from '../assistant/states'
import { AppShell } from '../components/AppShell'
import { cx } from '../ui/cx'
import { LogoMark } from '../ui/LogoMark'

type Entry =
  | { id: number; question: string; status: 'pending' }
  | { id: number; question: string; status: 'answered'; response: AskResponse }
  | { id: number; question: string; status: 'failed'; failure: ShownFailure }

// The examples the policies answer; the last example is there to show a refusal.
const FOLLOW_UPS = EXAMPLE_QUESTIONS.slice(0, 3)

function SendIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  )
}

export function AssistantPage() {
  const [draft, setDraft] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  // In the order asked, above the question box. Kept in memory only: a reload starts afresh.
  const [entries, setEntries] = useState<Entry[]>([])
  const [announcement, setAnnouncement] = useState('')
  const nextId = useRef(1)
  // The entry to focus once it has rendered with its outcome.
  const focusAfterRender = useRef<number | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const entryRefs = useRef(new Map<number, HTMLElement>())
  const ids = useId()

  const inFlight = entries.some((e) => e.status === 'pending')
  const length = questionLength(draft)
  const tooShort = length < QUESTION_MIN_LENGTH
  const tooLong = length > QUESTION_MAX_LENGTH
  const canSubmit = !inFlight && !tooShort && !tooLong

  useEffect(() => {
    if (focusAfterRender.current === null) return
    entryRefs.current.get(focusAfterRender.current)?.focus()
    focusAfterRender.current = null
  }, [entries])

  async function ask(question: string, replaceId?: number) {
    const id = replaceId ?? nextId.current++
    const pending: Entry = { id, question, status: 'pending' }
    setEntries((list) => (replaceId ? list.map((e) => (e.id === id ? pending : e)) : [...list, pending]))
    setFieldError(null)
    setAnnouncement('Looking for the answer…')

    let settled: Entry | null
    try {
      const response = await askAssistant(question)
      settled = { id, question, status: 'answered', response }
      setAnnouncement(
        response.grounded
          ? `Answer ready, with ${response.citations.length} ${response.citations.length === 1 ? 'source' : 'sources'}.`
          : 'The policy documents do not cover that question.',
      )
      if (!replaceId) setDraft('')
    } catch (error) {
      const failure = describeFailure(error)
      if (failure.kind === 'signed-out') {
        // The API client tried one refresh and then signed out; the router shows the login page.
        return
      }
      if (failure.kind === 'invalid') {
        settled = null
        setFieldError(failure.message)
        setAnnouncement(failure.message)
      } else {
        // The question stays in the box, so nothing typed is lost.
        settled = { id, question, status: 'failed', failure }
        setAnnouncement(failure.message)
      }
    }

    if (settled) focusAfterRender.current = id
    else textareaRef.current?.focus()
    setEntries((list) =>
      settled ? list.map((e) => (e.id === id ? settled : e)) : list.filter((e) => e.id !== id),
    )
  }

  function onSubmit(event?: FormEvent) {
    event?.preventDefault()
    if (!canSubmit) return
    // Keep keyboard focus in the box when the button (about to be disabled) was used.
    textareaRef.current?.focus()
    void ask(draft.trim())
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      onSubmit()
    }
  }

  function fillExample(question: string) {
    setDraft(question)
    setFieldError(null)
    textareaRef.current?.focus()
  }

  const countId = `${ids}-count`
  const keysId = `${ids}-keys`
  const errorId = `${ids}-error`
  const invalid = fieldError !== null || tooLong
  const lengthMessage = tooLong
    ? `${length - QUESTION_MAX_LENGTH} characters over the ${QUESTION_MAX_LENGTH}-character limit`
    : `${length} / ${QUESTION_MAX_LENGTH} characters`
  const lastId = entries.at(-1)?.id

  return (
    <AppShell>
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
        <h1 className="text-center text-2xl font-semibold tracking-[-0.02em]">Policy assistant</h1>

        {entries.length === 0 ? (
          <EmptyState examples={EXAMPLE_QUESTIONS} onPick={fillExample} />
        ) : (
          <section aria-label="Questions and answers">
            <ol className="flex flex-col gap-10">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <article
                    ref={(node) => {
                      if (node) entryRefs.current.set(entry.id, node)
                      else entryRefs.current.delete(entry.id)
                    }}
                    tabIndex={-1}
                    aria-labelledby={`${ids}-q${entry.id}`}
                    aria-busy={entry.status === 'pending'}
                    // Clear of the sticky header when focus scrolls the answer into view.
                    className="flex scroll-mt-28 flex-col gap-5 rounded-lg outline-none focus-visible:shadow-focus"
                  >
                    <h2
                      id={`${ids}-q${entry.id}`}
                      className="max-w-[85%] self-end rounded-[20px_20px_6px_20px] bg-accent-soft px-[18px] py-3 text-base font-normal break-words"
                    >
                      <span className="sr-only">Question: </span>
                      {entry.question}
                    </h2>
                    <div className="flex flex-col gap-3.5">
                      <div className="flex items-center gap-2.5" aria-hidden="true">
                        <LogoMark size={24} />
                        <span className="text-[13px] font-semibold">ClaimLens</span>
                      </div>
                      {entry.status === 'pending' && <ReadingState />}
                      {entry.status === 'answered' && (
                        <AnswerCard
                          response={entry.response}
                          idPrefix={`${ids}-a${entry.id}`}
                          suggestions={entry.id === lastId ? FOLLOW_UPS : undefined}
                          onSuggest={fillExample}
                          suggestDisabled={inFlight}
                        />
                      )}
                      {entry.status === 'failed' && (
                        <FailureState
                          failure={entry.failure}
                          retryDisabled={inFlight}
                          onRetry={() => void ask(entry.question, entry.id)}
                        />
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          </section>
        )}

        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2">
          <label htmlFor={`${ids}-question`} className="sr-only">
            Your question
          </label>
          <div
            className={cx(
              'flex items-end gap-2 rounded-[20px] border bg-surface py-2 pr-2 pl-[18px] shadow-card',
              'transition-[border-color,box-shadow] duration-(--dur-fast) ease-standard focus-within:shadow-focus',
              invalid ? 'border-red-700 dark:border-red-400' : 'border-line-strong focus-within:border-link',
            )}
          >
            <textarea
              id={`${ids}-question`}
              ref={textareaRef}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                setFieldError(null)
              }}
              onKeyDown={onKeyDown}
              readOnly={inFlight}
              rows={2}
              aria-invalid={invalid}
              // Separate ids, so screen readers read the parts with a pause between them.
              aria-describedby={[fieldError ? errorId : null, countId, keysId].filter(Boolean).join(' ')}
              placeholder="Ask about your health, motor, home or term life policy"
              className="max-h-60 min-h-[52px] min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base leading-normal text-ink outline-none field-sizing-content placeholder:text-ink-3 read-only:text-ink-2"
            />
            <button
              type="submit"
              disabled={!canSubmit}
              aria-label={inFlight ? 'Asking…' : 'Ask'}
              className="grid size-11 flex-none place-items-center rounded-md bg-accent text-white transition-[background-color,transform,box-shadow] duration-(--dur-fast) ease-standard outline-none hover:bg-accent-hover focus-visible:shadow-focus active:scale-[0.96] active:bg-accent-press disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100"
            >
              <SendIcon />
            </button>
          </div>
          {fieldError && (
            <p id={errorId} className="px-1 text-sm text-red-700 dark:text-red-300">
              {fieldError}
            </p>
          )}
          <p
            className={cx(
              'flex flex-wrap justify-between gap-x-3 px-1 text-xs',
              tooLong ? 'font-medium text-red-700 dark:text-red-300' : 'text-ink-3',
            )}
          >
            <span id={countId}>
              <span data-testid="char-count">{lengthMessage}</span> · {QUESTION_MIN_LENGTH} to {QUESTION_MAX_LENGTH}
            </span>
            <span id={keysId} className="hidden sm:inline">
              Ctrl+Enter or ⌘+Enter to send
            </span>
          </p>
        </form>

        <footer className="-mt-2 flex flex-col gap-1.5 text-center text-xs leading-normal text-ink-3">
          <p>Answers come from the four sample policies. Check the cited page before you act.</p>
          <p>
            Ask about four sample policies (health, motor, home and term life) from Northwind Assurance, a fictional
            insurer. Answers come only from those documents and cite the passages they use. This is a demonstration,
            not insurance or legal advice.
          </p>
        </footer>

        {/* Announces each outcome to screen readers; focus also moves to the new answer. */}
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    </AppShell>
  )
}
