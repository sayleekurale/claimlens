import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'

import { ASSISTANT_PATH } from '../routes'
import { RequireAuth } from './RequireAuth'
import { STAFF_ROLES, useAuth } from './context'

/** Staff-only pages. Customers are sent to the assistant before the page (and its requests) mounts. */
export function RequireStaff({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  if (state.status === 'signed-in' && !STAFF_ROLES.has(state.user.role)) {
    return <Navigate to={ASSISTANT_PATH} replace />
  }
  return <RequireAuth>{children}</RequireAuth>
}
