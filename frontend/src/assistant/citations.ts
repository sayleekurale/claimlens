export type AnswerPart = { kind: 'text'; text: string } | { kind: 'cite'; numbers: number[] }

// The backend renumbers the model's markers so that [1] is citations[0], [2] citations[1], and
// so on, and writes several as "[2, 1]" (backend/app/assistant/service.py, parse_answer).
const MARKER = /\[(\d+(?:\s*,\s*\d+)*)\]/g

/** Splits an answer into text and citation markers. A marker that names no citation stays text. */
export function splitAnswer(answer: string, citationCount: number): AnswerPart[] {
  const parts: AnswerPart[] = []
  let last = 0
  for (const match of answer.matchAll(MARKER)) {
    const numbers = match[1].split(',').map((n) => Number(n.trim()))
    if (!numbers.every((n) => n >= 1 && n <= citationCount)) continue
    if (match.index > last) parts.push({ kind: 'text', text: answer.slice(last, match.index) })
    parts.push({ kind: 'cite', numbers })
    last = match.index + match[0].length
  }
  if (last < answer.length) parts.push({ kind: 'text', text: answer.slice(last) })
  return parts
}
