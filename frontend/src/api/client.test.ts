import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, createApiClient, memoryTokenStore, type TokenStore } from './client'

const BASE = 'http://api.test'

function json(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const unauthorized = () => json(401, { error: { code: 'unauthorized', message: 'Invalid or expired token' } })

interface Call {
  url: string
  method: string
  authorization: string | null
  body: unknown
}

/** A fake fetch that answers from a route handler and records every call. */
function fakeBackend(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const call: Call = {
      url: String(input).replace(BASE, ''),
      method: init?.method ?? 'GET',
      authorization: headers.get('Authorization'),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }
    calls.push(call)
    return handler(call)
  })
  return { calls, fetchFn: fetchFn as unknown as typeof fetch }
}

let tokens: TokenStore
let onAuthFailure: ReturnType<typeof vi.fn<() => void>>

beforeEach(() => {
  tokens = memoryTokenStore()
  onAuthFailure = vi.fn<() => void>()
})

function client(fetchFn: typeof fetch) {
  const api = createApiClient({ baseUrl: BASE, tokens, fetchFn })
  api.setAuthFailureHandler(onAuthFailure)
  return api
}

describe('requests', () => {
  it('attaches the access token as a bearer header', async () => {
    tokens.set({ access_token: 'access-1', refresh_token: 'refresh-1' })
    const { calls, fetchFn } = fakeBackend(() => json(200, { ok: true }))

    await expect(client(fetchFn).get('/api/v1/analytics/claims/by-region')).resolves.toEqual({ ok: true })

    expect(calls).toHaveLength(1)
    expect(calls[0].authorization).toBe('Bearer access-1')
  })

  it('turns the error envelope into an ApiError', async () => {
    tokens.set({ access_token: 'access-1', refresh_token: 'refresh-1' })
    const { fetchFn } = fakeBackend(() =>
      json(403, { error: { code: 'forbidden', message: 'Insufficient role' } }),
    )

    const error = await client(fetchFn).get('/x').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 403, code: 'forbidden', message: 'Insufficient role' })
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('fails without calling the API when nobody is signed in', async () => {
    const { calls, fetchFn } = fakeBackend(() => json(200, {}))

    await expect(client(fetchFn).get('/x')).rejects.toMatchObject({ status: 401 })

    expect(calls).toHaveLength(0)
    expect(onAuthFailure).toHaveBeenCalledOnce()
  })
})

describe('refresh on 401', () => {
  it('refreshes once, stores the rotated pair and retries with the new token', async () => {
    tokens.set({ access_token: 'expired', refresh_token: 'refresh-1' })
    const { calls, fetchFn } = fakeBackend((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return json(200, { access_token: 'access-2', refresh_token: 'refresh-2', token_type: 'bearer', expires_in: 900 })
      }
      return call.authorization === 'Bearer access-2' ? json(200, { data: 1 }) : unauthorized()
    })

    await expect(client(fetchFn).get('/x')).resolves.toEqual({ data: 1 })

    expect(calls.map((c) => c.url)).toEqual(['/x', '/api/v1/auth/refresh', '/x'])
    expect(calls[1]).toMatchObject({ method: 'POST', authorization: null, body: { refresh_token: 'refresh-1' } })
    expect(tokens.get()).toEqual({ access_token: 'access-2', refresh_token: 'refresh-2' })
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('shares one refresh between concurrent 401s, because the server rotates refresh tokens', async () => {
    tokens.set({ access_token: 'expired', refresh_token: 'refresh-1' })
    let refreshes = 0
    const { calls, fetchFn } = fakeBackend(async (call) => {
      if (call.url === '/api/v1/auth/refresh') {
        refreshes += 1
        await new Promise((resolve) => setTimeout(resolve, 10))
        // A second use of refresh-1 would be rejected, as the real server does.
        return refreshes === 1
          ? json(200, { access_token: 'access-2', refresh_token: 'refresh-2' })
          : unauthorized()
      }
      return call.authorization === 'Bearer access-2' ? json(200, { url: call.url }) : unauthorized()
    })
    const api = client(fetchFn)

    const results = await Promise.all(['/a', '/b', '/c', '/d'].map((path) => api.get(path)))

    expect(results).toEqual([{ url: '/a' }, { url: '/b' }, { url: '/c' }, { url: '/d' }])
    expect(refreshes).toBe(1)
    expect(calls.filter((c) => c.url !== '/api/v1/auth/refresh')).toHaveLength(8)
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('retries without refreshing again when another request already refreshed', async () => {
    tokens.set({ access_token: 'expired', refresh_token: 'refresh-1' })
    const { calls, fetchFn } = fakeBackend((call) => {
      if (call.authorization === 'Bearer expired') {
        // Simulates a refresh finishing elsewhere while this request was in flight.
        tokens.set({ access_token: 'access-2', refresh_token: 'refresh-2' })
        return unauthorized()
      }
      return json(200, { ok: true })
    })

    await expect(client(fetchFn).get('/x')).resolves.toEqual({ ok: true })

    expect(calls.map((c) => c.url)).toEqual(['/x', '/x'])
  })

  it('signs out and stops when the refresh is rejected', async () => {
    tokens.set({ access_token: 'expired', refresh_token: 'revoked' })
    const { calls, fetchFn } = fakeBackend(() => unauthorized())

    await expect(client(fetchFn).get('/x')).rejects.toMatchObject({ status: 401 })

    expect(calls.map((c) => c.url)).toEqual(['/x', '/api/v1/auth/refresh'])
    expect(tokens.get()).toBeNull()
    expect(onAuthFailure).toHaveBeenCalledOnce()
  })

  it('does not refresh a second time when the retried request is still 401', async () => {
    tokens.set({ access_token: 'expired', refresh_token: 'refresh-1' })
    const { calls, fetchFn } = fakeBackend((call) =>
      call.url === '/api/v1/auth/refresh'
        ? json(200, { access_token: 'access-2', refresh_token: 'refresh-2' })
        : unauthorized(),
    )

    await expect(client(fetchFn).get('/x')).rejects.toMatchObject({ status: 401 })

    expect(calls.map((c) => c.url)).toEqual(['/x', '/api/v1/auth/refresh', '/x'])
    expect(tokens.get()).toBeNull()
    expect(onAuthFailure).toHaveBeenCalledOnce()
  })

  it('keeps the session when the refresh fails for a network reason', async () => {
    tokens.set({ access_token: 'expired', refresh_token: 'refresh-1' })
    const { fetchFn } = fakeBackend((call) => {
      if (call.url === '/api/v1/auth/refresh') throw new TypeError('Failed to fetch')
      return unauthorized()
    })

    await expect(client(fetchFn).get('/x')).rejects.toThrow('Failed to fetch')

    expect(tokens.get()).toEqual({ access_token: 'expired', refresh_token: 'refresh-1' })
    expect(onAuthFailure).not.toHaveBeenCalled()
  })
})

describe('login and logout', () => {
  it('stores the token pair from a successful login', async () => {
    const { calls, fetchFn } = fakeBackend(() =>
      json(200, { access_token: 'access-1', refresh_token: 'refresh-1', token_type: 'bearer', expires_in: 900 }),
    )

    await client(fetchFn).login('Admin@Example.com', 'secret-password')

    expect(calls[0]).toMatchObject({
      url: '/api/v1/auth/login',
      method: 'POST',
      authorization: null,
      body: { email: 'Admin@Example.com', password: 'secret-password' },
    })
    expect(tokens.get()).toEqual({ access_token: 'access-1', refresh_token: 'refresh-1' })
  })

  it('reports bad credentials without trying to refresh', async () => {
    const { calls, fetchFn } = fakeBackend(() =>
      json(401, { error: { code: 'unauthorized', message: 'Invalid email or password' } }),
    )

    await expect(client(fetchFn).login('a@example.com', 'wrong')).rejects.toMatchObject({
      status: 401,
      message: 'Invalid email or password',
    })

    expect(calls).toHaveLength(1)
    expect(onAuthFailure).not.toHaveBeenCalled()
  })

  it('clears tokens locally and revokes the refresh token on logout', async () => {
    tokens.set({ access_token: 'access-1', refresh_token: 'refresh-1' })
    const { calls, fetchFn } = fakeBackend(() => new Response(null, { status: 204 }))

    await client(fetchFn).logout()

    expect(tokens.get()).toBeNull()
    expect(calls[0]).toMatchObject({ url: '/api/v1/auth/logout', method: 'POST', body: { refresh_token: 'refresh-1' } })
  })
})
