import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

import { DASHBOARD_ROLES, useAuth } from '../auth/context'
import { ASSISTANT_PATH, DASHBOARD_PATH } from '../routes'
import { segmentedItemClass, segmentedTrackClass } from '../ui/segmented'
import { Logo } from '../ui/LogoMark'
import { cx } from '../ui/cx'
import { AccountMenu } from './AccountMenu'

const NAV = [
  { to: DASHBOARD_PATH, label: 'Dashboard', end: true },
  { to: ASSISTANT_PATH, label: 'Assistant', end: false },
]

/**
 * Signed-in pages: the frosted sticky header and a content column up to 1200px wide.
 * Staff and the read-only viewer switch between both pages; customers only use the assistant,
 * so they get no page switch.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { state, logout } = useAuth()
  const user = state.status === 'signed-in' ? state.user : null
  const seesDashboard = user !== null && DASHBOARD_ROLES.has(user.role)

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-glass backdrop-blur-[20px] backdrop-saturate-[180%]">
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-10">
          <div className="sm:w-[200px]">
            <Logo />
          </div>
          {seesDashboard && (
            <nav aria-label="Main" className={cx(segmentedTrackClass, 'order-last w-full sm:order-none sm:w-[260px]')}>
              {NAV.map((item) => (
                // NavLink sets aria-current="page" on the link for the current page.
                <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => segmentedItemClass(isActive)}>
                  {item.label}
                </NavLink>
              ))}
            </nav>
          )}
          {user && (
            <div className="flex items-center justify-end gap-3 sm:w-[200px]">
              {user.role === 'viewer' && <span className="text-[13px] whitespace-nowrap text-ink-3">Demo · read-only</span>}
              <AccountMenu user={user} onSignOut={() => void logout()} />
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-content px-4 pt-6 pb-8 sm:px-10 sm:pt-12 sm:pb-16">{children}</main>
    </div>
  )
}
