/**
 * Fetch wrapper for the ClaimLens API.
 *
 * Authenticated requests carry the access token. On a 401 the client refreshes the token pair
 * once and retries once. The backend rotates refresh tokens (each one works a single time), so
 * concurrent 401s share one refresh. If the refresh is rejected, or the retry is still 401, the
 * tokens are cleared and the auth-failure handler sends the user back to the login page.
 */

export interface TokenPair {
  access_token: string
  refresh_token: string
}

export interface TokenStore {
  get(): TokenPair | null
  set(pair: TokenPair): void
  clear(): void
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

const ACCESS_KEY = 'claimlens.access_token'
const REFRESH_KEY = 'claimlens.refresh_token'

export function localStorageTokenStore(storage: Storage = window.localStorage): TokenStore {
  return {
    get() {
      const access_token = storage.getItem(ACCESS_KEY)
      const refresh_token = storage.getItem(REFRESH_KEY)
      return access_token && refresh_token ? { access_token, refresh_token } : null
    },
    set(pair) {
      storage.setItem(ACCESS_KEY, pair.access_token)
      storage.setItem(REFRESH_KEY, pair.refresh_token)
    },
    clear() {
      storage.removeItem(ACCESS_KEY)
      storage.removeItem(REFRESH_KEY)
    },
  }
}

export function memoryTokenStore(): TokenStore {
  let pair: TokenPair | null = null
  return {
    get: () => pair,
    set: (next) => {
      pair = { ...next }
    },
    clear: () => {
      pair = null
    },
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal
}

interface ClientConfig {
  baseUrl: string
  tokens: TokenStore
  /** Defaults to the global fetch, looked up on every request. */
  fetchFn?: typeof fetch
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const body = await response.json()
    if (body?.error?.message) {
      return new ApiError(response.status, body.error.code ?? 'error', body.error.message)
    }
  } catch {
    // Not JSON (a proxy error page, for example): fall back to the status line.
  }
  return new ApiError(response.status, 'http_error', `Request failed (${response.status})`)
}

export function createApiClient({ baseUrl, tokens, fetchFn }: ClientConfig) {
  const doFetch: typeof fetch = fetchFn ?? ((input, init) => globalThis.fetch(input, init))
  let onAuthFailure: () => void = () => {}
  let refreshInFlight: Promise<boolean> | null = null

  function send(path: string, options: RequestOptions, accessToken?: string): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`
    return doFetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    })
  }

  /** Resolves true with a new pair stored, false if the server rejected the refresh token.
   *  A network failure rejects instead, so a dropped connection does not sign the user out. */
  function refreshTokens(): Promise<boolean> {
    refreshInFlight ??= (async () => {
      const current = tokens.get()
      if (!current) return false
      const response = await send('/api/v1/auth/refresh', {
        method: 'POST',
        body: { refresh_token: current.refresh_token },
      })
      if (!response.ok) return false
      const pair = (await response.json()) as TokenPair
      tokens.set({ access_token: pair.access_token, refresh_token: pair.refresh_token })
      return true
    })().finally(() => {
      refreshInFlight = null
    })
    return refreshInFlight
  }

  function signOut(): void {
    tokens.clear()
    onAuthFailure()
  }

  async function authorized<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const sentWith = tokens.get()?.access_token
    if (!sentWith) {
      signOut()
      throw new ApiError(401, 'unauthorized', 'Not signed in')
    }
    let response = await send(path, options, sentWith)

    if (response.status === 401) {
      const latest = tokens.get()?.access_token
      // Another request may already have refreshed while this one was in flight.
      const renewed = latest !== undefined && latest !== sentWith ? true : await refreshTokens()
      if (renewed) {
        response = await send(path, options, tokens.get()?.access_token)
      }
      if (response.status === 401) {
        const error = await toApiError(response)
        signOut()
        throw error
      }
    }
    if (!response.ok) throw await toApiError(response)
    return (await response.json()) as T
  }

  return {
    setAuthFailureHandler(handler: () => void) {
      onAuthFailure = handler
    },

    hasSession: () => tokens.get() !== null,

    get<T>(path: string, signal?: AbortSignal): Promise<T> {
      return authorized<T>(path, { signal })
    },

    async login(email: string, password: string): Promise<void> {
      const response = await send('/api/v1/auth/login', { method: 'POST', body: { email, password } })
      if (!response.ok) throw await toApiError(response)
      const pair = (await response.json()) as TokenPair
      tokens.set({ access_token: pair.access_token, refresh_token: pair.refresh_token })
    },

    /** Forgets the session locally at once, then asks the server to revoke the refresh token. */
    async logout(): Promise<void> {
      const current = tokens.get()
      tokens.clear()
      if (!current) return
      try {
        await send('/api/v1/auth/logout', { method: 'POST', body: { refresh_token: current.refresh_token } })
      } catch {
        // Already signed out locally; the refresh token expires on its own.
      }
    },
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
