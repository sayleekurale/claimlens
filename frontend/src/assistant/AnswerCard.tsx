import { useEffect, useRef, useState, type MouseEvent } from 'react'

import type { AskResponse, Citation } from '../api/assistant'
import { revealStep } from '../motion/revealStep'
import { useReducedMotion } from '../motion/useReducedMotion'
import { Button } from '../ui/Button'
import { cx } from '../ui/cx'
import { answerParagraphs } from './answer'
import { splitAnswer } from './citations'

const FOCUS = 'outline-none focus-visible:shadow-focus'

/** A reveal step's props with the element's own classes kept. */
const withStep = (step: ReturnType<typeof revealStep>, className: string) => ({
  className: cx(className, step.className),
  style: step.style,
})

/** A grounded answer with numbered sources, or the calm "not in the policies" panel. */
export function AnswerCard({
  response,
  idPrefix,
  suggestions,
  onSuggest,
  suggestDisabled,
}: {
  response: AskResponse
  idPrefix: string
  /** Questions to offer after a not-found answer (only on the latest one). */
  suggestions?: string[]
  onSuggest?: (question: string) => void
  suggestDisabled?: boolean
}) {
  const reduced = useReducedMotion()

  if (!response.grounded) {
    return (
      <div className="flex flex-col gap-3.5" data-testid="not-found">
        <div {...revealStep(0, reduced)}>
          <div className="flex flex-col gap-2 rounded-[16px] bg-surface-2 p-5">
            <h3 className="text-[17px] font-semibold">I couldn’t find this in the policies</h3>
            <p className="text-sm leading-[1.55] text-ink-2">
              None of the four sample policies covers this, so there is no answer to give. Try asking about health,
              motor, home or term life cover.
            </p>
          </div>
        </div>
        {suggestions && onSuggest && suggestions.length > 0 && (
          <ul aria-label="Questions the policies answer" {...withStep(revealStep(1, reduced), 'flex flex-wrap gap-2')}>
            {suggestions.map((question) => (
              <li key={question}>
                <Button
                  variant="secondary"
                  className="py-2 text-left text-sm font-medium"
                  disabled={suggestDisabled}
                  onClick={() => onSuggest(question)}
                >
                  {question}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  return <GroundedAnswer response={response} idPrefix={idPrefix} reduced={reduced} />
}

function GroundedAnswer({ response, idPrefix, reduced }: { response: AskResponse; idPrefix: string; reduced: boolean }) {
  const { citations } = response
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set())
  // The source a marker asked for: focused and scrolled to once it is showing.
  const target = useRef<number | null>(null)
  const cardRefs = useRef(new Map<number, HTMLElement>())

  useEffect(() => {
    if (target.current === null) return
    const card = cardRefs.current.get(target.current)
    target.current = null
    card?.focus({ preventScroll: true })
    // jsdom has no scrollIntoView.
    card?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [open, reduced])

  const sourceId = (n: number) => `${idPrefix}-source-${n}`
  const label = (n: number) => `Source ${n}: ${citations[n - 1].document_title}, page ${citations[n - 1].page_number}`

  function toggle(n: number) {
    setOpen((current) => {
      const next = new Set(current)
      if (next.has(n)) next.delete(n)
      else next.add(n)
      return next
    })
  }

  function showSource(event: MouseEvent, n: number) {
    // Open the excerpt the marker points to, then move to it (it does not exist to jump to yet).
    event.preventDefault()
    target.current = n
    setOpen((current) => new Set(current).add(n))
  }

  const paragraphs = answerParagraphs(response.answer)

  return (
    <div className="flex flex-col gap-3.5">
      <div data-testid="answer" className="flex flex-col gap-3.5 text-base leading-[1.65] sm:text-[17px]">
        {paragraphs.map((paragraph, index) => (
          <p key={index} {...revealStep(index, reduced)}>
            {splitAnswer(paragraph, citations.length).map((part, i) =>
              part.kind === 'text' ? (
                <span key={i}>{part.text}</span>
              ) : (
                <span key={i} className="whitespace-nowrap text-ink-3">
                  [
                  {part.numbers.map((n, j) => (
                    <span key={n}>
                      {j > 0 && ', '}
                      <a
                        href={`#${sourceId(n)}`}
                        aria-label={label(n)}
                        onClick={(event) => showSource(event, n)}
                        className={`rounded-sm font-medium text-link underline decoration-link/40 underline-offset-2 hover:decoration-link ${FOCUS}`}
                      >
                        {n}
                      </a>
                    </span>
                  ))}
                  ]
                </span>
              ),
            )}
          </p>
        ))}
      </div>

      {citations.length > 0 && (
        <div data-testid="sources" {...withStep(revealStep(paragraphs.length, reduced), 'flex flex-col gap-3.5')}>
          <h3 className="sr-only">Sources</h3>
          <ul className="flex flex-wrap gap-2">
            {citations.map((citation, i) => (
              <li key={i} className="min-w-0">
                <SourceChip
                  number={i + 1}
                  citation={citation}
                  expanded={open.has(i + 1)}
                  controls={sourceId(i + 1)}
                  onToggle={() => toggle(i + 1)}
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-2" hidden={open.size === 0}>
            {citations.map((citation, i) => (
              <SourceExcerpt
                key={i}
                id={sourceId(i + 1)}
                citation={citation}
                hidden={!open.has(i + 1)}
                cardRef={(node) => {
                  if (node) cardRefs.current.set(i + 1, node)
                  else cardRefs.current.delete(i + 1)
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function SourceChip({
  number,
  citation,
  expanded,
  controls,
  onToggle,
}: {
  number: number
  citation: Citation
  expanded: boolean
  controls: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      // One label, so the parts can't run together: the same wording as the answer's markers.
      aria-label={`Source ${number}: ${citation.document_title}, page ${citation.page_number}`}
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onToggle}
      className={`inline-flex min-h-11 max-w-full items-center gap-2 rounded-pill border py-1 pr-3.5 pl-2 text-left text-[13px] text-ink transition-colors duration-(--dur-fast) ease-standard sm:min-h-9 ${
        expanded ? 'border-link bg-accent-soft' : 'border-line-strong bg-surface hover:bg-surface-2'
      } ${FOCUS}`}
    >
      <span className="grid size-[22px] shrink-0 place-items-center rounded-pill bg-accent-soft text-[12px] font-semibold text-link">
        {number}
      </span>
      <span className="min-w-0">
        {citation.document_title}, p.{citation.page_number}
      </span>
    </button>
  )
}

function SourceExcerpt({
  id,
  citation,
  hidden,
  cardRef,
}: {
  id: string
  citation: Citation
  hidden: boolean
  cardRef: (node: HTMLElement | null) => void
}) {
  return (
    <figure
      id={id}
      ref={cardRef}
      hidden={hidden}
      tabIndex={-1}
      data-testid="source"
      // Fades in each time it opens (display: none restarts the animation). Clear of the sticky header.
      className={`cl-fade scroll-mt-28 rounded-[16px] border border-line bg-surface px-5 py-[18px] shadow-card ${FOCUS}`}
    >
      <figcaption className="mb-1.5 text-[12px] font-semibold text-ink-3">
        {citation.document_title} · page {citation.page_number}
      </figcaption>
      <blockquote className="text-sm leading-[1.6] whitespace-pre-line text-ink-2">{citation.excerpt}</blockquote>
    </figure>
  )
}
