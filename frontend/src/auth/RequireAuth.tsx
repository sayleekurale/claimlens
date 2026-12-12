import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import { useAuth } from './context'

export function SessionCheck() {
  return (
    <div className="grid min-h-screen place-items-center text-sm text-ink-muted" role="status">
      Checking your session…
    </div>
  )
}

/** Any signed-in role may continue; signed-out users go to the login page. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') return <SessionCheck />
  if (state.status === 'signed-out') {
    return <Navigate to="/login" replace state={{ from: location.pathname, reason: state.reason }} />
  }
  return children
}
