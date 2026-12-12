import { useCallback, useEffect, useState } from 'react'

export interface ApiState<T> {
  data: T | undefined
  error: Error | undefined
  loading: boolean
  retry: () => void
}

/** Loads once on mount (and on retry). `load` must be a stable function reference. */
export function useApi<T>(load: (signal: AbortSignal) => Promise<T>): ApiState<T> {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Omit<ApiState<T>, 'retry'>>({
    data: undefined,
    error: undefined,
    loading: true,
  })

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ data, error: undefined, loading: false })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        const asError = error instanceof Error ? error : new Error(String(error))
        setState({ data: undefined, error: asError, loading: false })
      },
    )
    return () => controller.abort()
  }, [load, attempt])

  const retry = useCallback(() => {
    setState((previous) => ({ data: previous.data, error: undefined, loading: true }))
    setAttempt((n) => n + 1)
  }, [])
  return { ...state, retry }
}
