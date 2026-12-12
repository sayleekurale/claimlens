import { vi } from 'vitest'

import type { User, UserRole } from '../api/types'

export interface Call {
  path: string
  method: string
  authorization: string | null
  body: unknown
}

type Handler = (call: Call) => Response | Promise<Response> | undefined

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

export const errorBody = (code: string, message: string, details?: unknown) => ({
  error: details === undefined ? { code, message } : { code, message, details },
})

const USERS: Record<UserRole, User> = {
  admin: { id: 1, email: 'admin@example.test', role: 'admin' },
  analyst: { id: 2, email: 'analyst@example.test', role: 'analyst' },
  customer: { id: 3, email: 'customer@example.test', role: 'customer' },
  viewer: { id: 4, email: 'viewer@example.test', role: 'viewer' },
}

/**
 * Signs in as `role` (tokens in localStorage) and replaces fetch with a fake API that records
 * every call. `/auth/me` answers for any token; `handler` answers everything else, and anything
 * it leaves unanswered is a 404 so a stray request shows up in `calls`.
 */
export function fakeApi(role: UserRole, handler: Handler = () => undefined) {
  window.localStorage.setItem('claimlens.access_token', 'access-1')
  window.localStorage.setItem('claimlens.refresh_token', 'refresh-1')
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: Call = {
        path: new URL(String(input)).pathname,
        method: init?.method ?? 'GET',
        authorization: new Headers(init?.headers).get('Authorization'),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      }
      calls.push(call)
      if (call.path === '/api/v1/auth/me') return json(200, USERS[role])
      return (await handler(call)) ?? json(404, errorBody('not_found', 'Not found'))
    }),
  )
  return {
    calls,
    asks: () => calls.filter((c) => c.path === '/api/v1/assistant/ask'),
    analytics: () => calls.filter((c) => c.path.startsWith('/api/v1/analytics')),
  }
}
