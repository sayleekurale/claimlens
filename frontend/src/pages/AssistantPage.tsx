import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

import { askAssistant, type AskResponse } from '../api/assistant'
import { AnswerCard } from '../assistant/AnswerCard'
import { describeFailure, type AskFailure } from '../assistant/errors'
import { EXAMPLE_QUESTIONS, QUESTION_MAX_LENGTH, QUESTION_MIN_LENGTH, questionLength } from '../assistant/question'
import { AppShell } from '../components/AppShell'

type Entry =
  | { id: number; question: string; status: 'pending' }
  | { id: number; question: string; status: 'answered'; response: AskResponse }
  | { id: number; question: string; status: 'failed'; failure: Exclude<AskFailure, { kind: 'invalid' | 'signed-out' }> }

const FOCUS_RING = 'outline-link focus-visible:outline-2 focus-visible:outline-offset-2'

export function AssistantPage() {
  const [draft, setDraft] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  // Newest first, directly under the question box. Kept in memory only: a reload starts afresh.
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
    setEntries((list) => (replaceId ? list.map((e) => (e.id === id ? pending : e)) : [pending, ...list]))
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

  const hintId = `${ids}-hint`
  const errorId = `${ids}-error`
  const lengthMessage = tooLong
    ? `${length - QUESTION_MAX_LENGTH} characters over the ${QUESTION_MAX_LENGTH}-character limit`
    : `${length} / ${QUESTION_MAX_LENGTH} characters`

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl">
        <div className="mb-5">
          <h1 className="text-xl font-semibold">Policy assistant</h1>
          <p className="mt-1 text-sm text-ink-3">
            Ask about four sample policies (health, motor, home and term life) from Northwind Assurance, a
            fictional insurer. Answers come only from those documents and cite the passages they use. This is a
            demonstration, not insurance or legal advice.
          </p>
        </div>

        <form onSubmit={onSubmit} className="rounded-lg border border-line bg-surface p-4 shadow-sm sm:p-5" noValidate>
          <label htmlFor={`${ids}-question`} className="block text-sm font-medium">
            Your question
          </label>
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
            rows={3}
            aria-invalid={fieldError !== null || tooLong}
            aria-describedby={fieldError ? `${errorId} ${hintId}` : hintId}
            placeholder="For example: how soon must I report a car accident?"
            className={`mt-1.5 block w-full resize-y rounded-md border px-3 py-2 text-sm outline-none focus:ring-2 read-only:bg-surface-2 ${
              fieldError || tooLong
                ? 'border-red-700 dark:border-red-400 focus:ring-red-700/25'
                : 'border-line-strong focus:border-accent focus:ring-accent/25'
            }`}
          />
          {fieldError && (
            <p id={errorId} className="mt-1.5 text-sm text-red-700 dark:text-red-300">
              {fieldError}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p id={hintId} className={`text-xs ${tooLong ? 'font-medium text-red-700 dark:text-red-300' : 'text-ink-3'}`}>
              <span data-testid="char-count">{lengthMessage}</span>
              <span className="hidden sm:inline">
                {' '}
                · {QUESTION_MIN_LENGTH} to {QUESTION_MAX_LENGTH} · Ctrl+Enter or ⌘+Enter to send
              </span>
              <span className="sm:hidden">
                {' '}
                · {QUESTION_MIN_LENGTH} to {QUESTION_MAX_LENGTH}
              </span>
            </p>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
            >
              {inFlight ? 'Asking…' : 'Ask'}
            </button>
          </div>

          <div className="mt-4 border-t border-line pt-3">
            <p className="text-xs font-medium text-ink-3" id={`${ids}-examples`}>
              Try an example
            </p>
            <ul className="mt-2 flex flex-wrap gap-2" aria-labelledby={`${ids}-examples`}>
              {EXAMPLE_QUESTIONS.map((question) => (
                <li key={question}>
                  <button
                    type="button"
                    onClick={() => fillExample(question)}
                    disabled={inFlight}
                    className={`rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-left text-xs text-link hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                  >
                    {question}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </form>

        {/* Announces each outcome to screen readers; focus also moves to the new answer. */}
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>

        {entries.length > 0 && (
          <section aria-label="Questions and answers" className="mt-6">
            <ol className="space-y-4">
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
                    // Clear of the sticky header when focus scrolls the card into view.
                    className={`scroll-mt-28 rounded-lg border border-line bg-surface p-4 shadow-sm sm:p-5 ${FOCUS_RING}`}
                  >
                    <h2 id={`${ids}-q${entry.id}`} className="text-sm font-semibold break-words">
                      <span className="sr-only">Question: </span>
                      {entry.question}
                    </h2>
                    {entry.status === 'pending' && <PendingAnswer />}
                    {entry.status === 'answered' && (
                      <AnswerCard response={entry.response} idPrefix={`${ids}-a${entry.id}`} />
                    )}
                    {entry.status === 'failed' && (
                      <FailureNotice
                        failure={entry.failure}
                        disabled={inFlight}
                        onRetry={() => void ask(entry.question, entry.id)}
                      />
                    )}
                  </article>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </AppShell>
  )
}

function PendingAnswer() {
  return (
    <div className="mt-3 space-y-2" aria-hidden="true">
      <div className="h-3 w-11/12 animate-pulse rounded bg-skeleton" />
      <div className="h-3 w-9/12 animate-pulse rounded bg-skeleton" />
      <p className="pt-1 text-xs text-ink-3">Searching the policy documents…</p>
    </div>
  )
}

function FailureNotice({
  failure,
  disabled,
  onRetry,
}: {
  failure: Extract<Entry, { status: 'failed' }>['failure']
  disabled: boolean
  onRetry: () => void
}) {
  const limited = failure.kind === 'rate-limited'
  return (
    <div
      className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5 ${
        limited ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-100' : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200'
      }`}
    >
      <p className="text-sm">{failure.message}</p>
      {!limited && (
        <button
          type="button"
          onClick={onRetry}
          disabled={disabled}
          className={`rounded-md border border-red-300 dark:border-red-800 bg-surface px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          Try again
        </button>
      )}
    </div>
  )
}
