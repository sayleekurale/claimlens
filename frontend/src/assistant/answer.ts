/** The answer as paragraphs: split on line breaks, blank lines dropped. */
export function answerParagraphs(answer: string): string[] {
  return answer
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}
