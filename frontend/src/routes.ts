import type { UserRole } from './api/types'
import { STAFF_ROLES } from './auth/context'

export const DASHBOARD_PATH = '/'
export const ASSISTANT_PATH = '/assistant'

/** Where a signed-in user starts: staff on the dashboard, customers on the assistant. */
export function homePathFor(role: UserRole): string {
  return STAFF_ROLES.has(role) ? DASHBOARD_PATH : ASSISTANT_PATH
}
