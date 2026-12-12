import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'

import { ApiError } from '../api'
import { useAuth, type SignedOutReason } from '../auth/context'
import { API_BASE_URL } from '../config'
import { DEMO_ACCOUNT } from '../demo'
import { homePathFor } from '../routes'
import { Button } from '../ui/Button'
import { LogoMark } from '../ui/LogoMark'

const FIELD =
  'h-[46px] w-full rounded-md border border-line-strong bg-surface px-3.5 text-[15px] text-ink outline-none ' +
  'transition-[border-color,box-shadow] duration-(--dur-fast) ease-standard placeholder:text-ink-3 ' +
  'focus:border-link focus:shadow-focus'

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
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="flex w-full max-w-[420px] flex-col gap-4">
        <div className="flex flex-col gap-5 rounded-xl border border-line bg-surface p-6 shadow-float sm:p-9">
          <div className="flex flex-col items-center gap-3.5 text-center">
            <LogoMark size={48} />
            <div>
              <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Sign in to ClaimLens</h1>
              <p className="mt-1 text-[15px] text-ink-2">Claims analytics for staff, policy questions for customers.</p>
            </div>
          </div>

          <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
            {notice && !error && (
              <p className="rounded-md bg-accent-soft px-4 py-3 text-sm text-ink" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p
                className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200"
                role="alert"
              >
                {error}
              </p>
            )}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-email" className="text-[13px] font-medium text-ink-2">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                required
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={FIELD}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-password" className="text-[13px] font-medium text-ink-2">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                placeholder="Your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={FIELD}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting || !email || !password}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>

          <section aria-labelledby="demo-heading" className="flex flex-col gap-3 rounded-[16px] bg-surface-2 p-5">
            <div>
              <h2 id="demo-heading" className="text-[15px] font-semibold">
                Try the demo
              </h2>
              <p className="mt-1 text-[13px] text-ink-2">A read-only account: browse the dashboard and ask the assistant.</p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
              <dt className="text-ink-2">Email</dt>
              <dd className="font-mono break-all">{DEMO_ACCOUNT.email}</dd>
              <dt className="text-ink-2">Password</dt>
              <dd className="font-mono break-all">{DEMO_ACCOUNT.password}</dd>
            </dl>
            <Button variant="secondary" onClick={fillDemoAccount}>
              Fill in the demo account
            </Button>
          </section>
        </div>

        <p className="text-center text-xs text-ink-3">API: {API_BASE_URL}</p>
      </div>
    </main>
  )
}
