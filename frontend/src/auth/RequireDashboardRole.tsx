import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'

import { ASSISTANT_PATH } from '../routes'
import { RequireAuth } from './RequireAuth'
import { DASHBOARD_ROLES, useAuth } from './context'

/** Dashboard pages (staff and viewers). Customers are sent to the assistant before the page (and its requests) mounts. */
export function RequireDashboardRole({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  if (state.status === 'signed-in' && !DASHBOARD_ROLES.has(state.user.role)) {
    return <Navigate to={ASSISTANT_PATH} replace />
  }
  return <RequireAuth>{children}</RequireAuth>
}
