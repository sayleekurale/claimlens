import type { UserRole } from './api/types'
import { DASHBOARD_ROLES } from './auth/context'

export const DASHBOARD_PATH = '/'
export const ASSISTANT_PATH = '/assistant'

/** Where a signed-in user starts: staff and viewers on the dashboard, customers on the assistant. */
export function homePathFor(role: UserRole): string {
  return DASHBOARD_ROLES.has(role) ? DASHBOARD_PATH : ASSISTANT_PATH
}
