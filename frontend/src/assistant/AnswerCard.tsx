import { useRef } from 'react'

import type { AskResponse, Citation } from '../api/assistant'
import { splitAnswer } from './citations'

const FOCUS_RING = 'outline-accent focus-visible:outline-2 focus-visible:outline-offset-2'

/** A grounded answer with numbered sources, or a calm "not in the documents" note. */
export function AnswerCard({ response, idPrefix }: { response: AskResponse; idPrefix: string }) {
  const sourceRefs = useRef(new Map<number, HTMLDetailsElement>())

  if (!response.grounded) {
    return (
      <div className="mt-3 rounded-md border border-black/10 bg-black/[0.03] px-3 py-2.5" data-testid="not-found">
        <p className="text-sm text-ink">{response.answer}</p>
        <p className="mt-1 text-xs text-ink-muted">
          The four sample policies don’t cover this. Try asking about health, motor, home or term life cover.
        </p>
      </div>
    )
  }

  const sourceId = (n: number) => `${idPrefix}-source-${n}`
  const label = (n: number) => {
    const c = response.citations[n - 1]
    return `Source ${n}: ${c.document_title}, page ${c.page_number}`
  }

  return (
    <div className="mt-3">
      <p className="text-sm leading-relaxed whitespace-pre-line text-ink" data-testid="answer">
        {splitAnswer(response.answer, response.citations.length).map((part, i) =>
          part.kind === 'text' ? (
            <span key={i}>{part.text}</span>
          ) : (
            <span key={i} className="whitespace-nowrap">
              [
              {part.numbers.map((n, j) => (
                <span key={n}>
                  {j > 0 && ', '}
                  <a
                    href={`#${sourceId(n)}`}
                    aria-label={label(n)}
                    // Open the excerpt the marker points to, then let the link scroll to it.
                    onClick={() => {
                      const details = sourceRefs.current.get(n)
                      if (details) details.open = true
                    }}
                    className={`rounded-sm font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent ${FOCUS_RING}`}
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

      {response.citations.length > 0 && (
        <div className="mt-4 border-t border-hairline pt-3">
          <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Sources</h3>
          <ol className="mt-2 space-y-2">
            {response.citations.map((citation, i) => (
              <Source
                key={i}
                number={i + 1}
                citation={citation}
                id={sourceId(i + 1)}
                detailsRef={(node) => {
                  if (node) sourceRefs.current.set(i + 1, node)
                  else sourceRefs.current.delete(i + 1)
                }}
              />
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

function Source({
  number,
  citation,
  id,
  detailsRef,
}: {
  number: number
  citation: Citation
  id: string
  detailsRef: (node: HTMLDetailsElement | null) => void
}) {
  return (
    <li id={id} className="scroll-mt-20 text-sm" data-testid="source">
      <div className="flex gap-2">
        <span className="w-5 shrink-0 text-right font-medium text-ink-muted tabular-nums">{number}.</span>
        <div className="min-w-0 flex-1">
          <p>
            <span className="font-medium">{citation.document_title}</span>
            <span className="text-ink-muted">, page {citation.page_number}</span>
          </p>
          <details ref={detailsRef} className="group mt-1">
            <summary
              className={`inline-block cursor-pointer rounded-sm text-xs font-medium text-accent hover:underline ${FOCUS_RING}`}
            >
              <span className="group-open:hidden">Show excerpt</span>
              <span className="hidden group-open:inline">Hide excerpt</span>
            </summary>
            <blockquote className="mt-2 border-l-2 border-hairline pl-3 text-xs leading-relaxed whitespace-pre-line text-ink-muted">
              {citation.excerpt}
            </blockquote>
          </details>
        </div>
      </div>
    </li>
  )
}
