import { createContext, useContext } from 'react'

import type { User, UserRole } from '../api/types'

export type SignedOutReason = 'expired' | 'signed-out' | 'unreachable'

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out'; reason?: SignedOutReason }
  | { status: 'signed-in'; user: User }

export interface AuthContextValue {
  state: AuthState
  login: (email: string, password: string) => Promise<User>
  logout: () => Promise<void>
}

export const STAFF_ROLES: ReadonlySet<UserRole> = new Set(['admin', 'analyst'])

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
