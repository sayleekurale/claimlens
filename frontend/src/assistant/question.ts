// Limits from backend/app/schemas/assistant.py (AskRequest.question).
export const QUESTION_MIN_LENGTH = 3
export const QUESTION_MAX_LENGTH = 500

// Three questions the documents answer (they pass the evaluation in docs/eval-results.md) and one
// they do not, so the refusal is easy to see.
export const EXAMPLE_QUESTIONS = [
  'How many days do I have to tell you about a car accident?',
  'How long is the waiting period for pre-existing conditions under the health policy?',
  'When does flood cover start on a new home insurance policy?',
  'Do I get a premium discount on the home policy for installing a monitored burglar alarm?',
]

/** Length as the backend measures it: surrounding whitespace stripped, counted in code points. */
export function questionLength(text: string): number {
  return [...text.trim()].length
}
