import type { User } from '../api/types'
import { useAuth } from '../auth/context'

export function NotAuthorizedPage({ user }: { user: User }) {
  const { logout } = useAuth()
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div
        className="w-full max-w-md rounded-lg border border-black/10 bg-white p-6 text-center shadow-sm"
        role="alert"
      >
        <p className="text-sm font-semibold tracking-wide text-red-700 uppercase">Not authorized</p>
        <h1 className="mt-2 text-xl font-semibold">This dashboard is for staff only</h1>
        <p className="mt-3 text-sm text-ink-muted">
          You are signed in as <span className="font-medium text-ink">{user.email}</span>, which has the{' '}
          <span className="font-medium text-ink">{user.role}</span> role. Claims analytics covers every
          customer, so only analysts and admins can open it.
        </p>
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-5 rounded-md border border-black/15 px-4 py-2 text-sm font-medium hover:bg-black/5"
        >
          Sign out
        </button>
      </div>
    </main>
  )
}
