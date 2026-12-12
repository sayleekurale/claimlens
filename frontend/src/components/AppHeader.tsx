import { NavLink } from 'react-router-dom'

import { DASHBOARD_ROLES, useAuth } from '../auth/context'
import { ASSISTANT_PATH, DASHBOARD_PATH } from '../routes'

const NAV = [
  { to: DASHBOARD_PATH, label: 'Dashboard', end: true },
  { to: ASSISTANT_PATH, label: 'Assistant', end: false },
]

/** Top bar for signed-in pages. Staff and viewers get links to both pages; customers only use the assistant. */
export function AppHeader({ subtitle }: { subtitle: string }) {
  const { state, logout } = useAuth()
  const user = state.status === 'signed-in' ? state.user : null
  const seesDashboard = user !== null && DASHBOARD_ROLES.has(user.role)

  return (
    <header className="sticky top-0 z-10 border-b border-black/10 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex items-baseline gap-3">
            <span className="text-sm font-semibold tracking-wide text-accent uppercase">ClaimLens</span>
            <span className="hidden text-sm text-ink-muted sm:inline">{subtitle}</span>
          </div>
          {seesDashboard && (
            <nav aria-label="Main">
              <ul className="flex items-center gap-1 text-sm">
                {NAV.map((item) => (
                  <li key={item.to}>
                    {/* NavLink sets aria-current="page" on the link for the current page. */}
                    <NavLink
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        `rounded-md px-2.5 py-1.5 font-medium outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 ${
                          isActive ? 'bg-accent/10 text-accent' : 'text-ink-muted hover:bg-black/5 hover:text-ink'
                        }`
                      }
                    >
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
        {user && (
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden truncate text-ink-muted md:inline">{user.email}</span>
            <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent capitalize">
              {user.role}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-md border border-black/15 px-3 py-1.5 text-xs font-medium outline-accent hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  )
}
