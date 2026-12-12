import { api } from '.'

// Mirrors backend/app/schemas/assistant.py.

export interface AskRequest {
  /** 3 to 500 characters after trimming (see QUESTION_MIN_LENGTH in assistant/question.ts). */
  question: string
}

export interface Citation {
  document_title: string
  page_number: number
  /** The full text of the retrieved chunk. */
  excerpt: string
  /** Cosine similarity between the question and the excerpt. */
  score: number
}

export interface AskResponse {
  /** Plain text. Markers such as [1] or [2, 1] refer to `citations` (1-based). */
  answer: string
  /** False when the documents do not answer the question; `citations` is then empty. */
  grounded: boolean
  citations: Citation[]
}

export const askAssistant = (question: string, signal?: AbortSignal) =>
  api.post<AskResponse>('/api/v1/assistant/ask', { question } satisfies AskRequest, signal)
