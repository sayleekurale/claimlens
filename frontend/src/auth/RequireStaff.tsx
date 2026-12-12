import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import { NotAuthorizedPage } from '../pages/NotAuthorizedPage'
import { STAFF_ROLES, useAuth } from './context'

/** Signed-out users go to the login page; signed-in users without a staff role are told why. */
export function RequireStaff({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-ink-muted" role="status">
        Checking your session…
      </div>
    )
  }
  if (state.status === 'signed-out') {
    return <Navigate to="/login" replace state={{ from: location.pathname, reason: state.reason }} />
  }
  if (!STAFF_ROLES.has(state.user.role)) {
    return <NotAuthorizedPage user={state.user} />
  }
  return children
}
