import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { api, ApiError } from '../api'
import { fetchMe } from '../api/analytics'
import { AuthContext, type AuthState } from './context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() =>
    api.hasSession() ? { status: 'loading' } : { status: 'signed-out' },
  )

  useEffect(() => {
    // The API client calls this when a refresh fails: the session is over.
    api.setAuthFailureHandler(() => setState({ status: 'signed-out', reason: 'expired' }))
  }, [])

  useEffect(() => {
    if (!api.hasSession()) return
    const controller = new AbortController()
    fetchMe(controller.signal).then(
      (user) => setState({ status: 'signed-in', user }),
      (error: unknown) => {
        if (controller.signal.aborted) return
        // A 401 has already been handled by the auth-failure handler.
        if (error instanceof ApiError && error.status === 401) return
        setState({ status: 'signed-out', reason: 'unreachable' })
      },
    )
    return () => controller.abort()
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    await api.login(email, password)
    // The role comes from the server, not from decoding the token in the browser.
    const user = await fetchMe()
    setState({ status: 'signed-in', user })
    return user
  }, [])

  const logout = useCallback(async () => {
    await api.logout()
    setState({ status: 'signed-out', reason: 'signed-out' })
  }, [])

  const value = useMemo(() => ({ state, login, logout }), [state, login, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
