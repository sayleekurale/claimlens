import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'

import { ApiError } from '../api'
import { useAuth, type SignedOutReason } from '../auth/context'
import { API_BASE_URL } from '../config'
import { DEMO_ACCOUNT } from '../demo'
import { homePathFor } from '../routes'

const NOTICES: Record<SignedOutReason, string | null> = {
  expired: 'Your session has expired. Sign in again to continue.',
  unreachable: `Could not reach the API at ${API_BASE_URL}. Check that the backend is running.`,
  'signed-out': null,
}

export function LoginPage() {
  const { state, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (state.status === 'signed-in') return <Navigate to={homePathFor(state.user.role)} replace />

  const reason = (location.state as { reason?: SignedOutReason } | null)?.reason
  const notice = reason ? NOTICES[reason] : null

  function fillDemoAccount() {
    setEmail(DEMO_ACCOUNT.email)
    setPassword(DEMO_ACCOUNT.password)
    setError(null)
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const user = await login(email.trim(), password)
      navigate(homePathFor(user.role), { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.status === 401 ? 'Incorrect email or password.' : err.message)
      } else {
        setError(`Could not reach the API at ${API_BASE_URL}.`)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <p className="text-sm font-semibold tracking-wide text-link uppercase">ClaimLens</p>
          <h1 className="mt-1 text-2xl font-semibold">Sign in</h1>
          <p className="mt-1 text-sm text-ink-3">Claims analytics for staff, policy questions for customers</p>
        </div>

        <form
          onSubmit={onSubmit}
          className="space-y-4 rounded-lg border border-line bg-surface p-6 shadow-sm"
          noValidate
        >
          {notice && !error && (
            <p className="rounded-md bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-sm text-amber-900 dark:text-amber-100" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="rounded-md bg-red-50 dark:bg-red-950/40 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">
              {error}
            </p>
          )}
          <label className="block">
            <span className="text-sm font-medium">Email</span>
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 block w-full rounded-md border border-line-strong px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 block w-full rounded-md border border-line-strong px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
            />
          </label>
          <button
            type="submit"
            disabled={submitting || !email || !password}
            className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <section
          aria-labelledby="demo-heading"
          className="mt-4 rounded-lg border border-accent/25 bg-accent-soft p-4 text-sm"
        >
          <h2 id="demo-heading" className="font-semibold">
            Try the demo
          </h2>
          <p className="mt-1 text-ink-3">A read-only account: browse the dashboard and ask the assistant.</p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-ink-3">Email</dt>
            <dd className="font-mono break-all">{DEMO_ACCOUNT.email}</dd>
            <dt className="text-ink-3">Password</dt>
            <dd className="font-mono">{DEMO_ACCOUNT.password}</dd>
          </dl>
          <button
            type="button"
            onClick={fillDemoAccount}
            className="mt-3 w-full rounded-md border border-accent/40 bg-surface px-3 py-2 text-sm font-medium text-link hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link"
          >
            Fill in the demo account
          </button>
        </section>

        <p className="mt-4 text-center text-xs text-ink-3">API: {API_BASE_URL}</p>
      </div>
    </main>
  )
}
