import { Link } from 'react-router-dom'

import { useAuth } from '../auth/context'
import { StatusScreen } from '../components/StatusScreen'
import { DASHBOARD_PATH, homePathFor } from '../routes'
import { buttonClass } from '../ui/buttonClass'

/** Any path the app doesn't have. Signed-in users go back to their start page; others to sign in. */
export function NotFoundPage() {
  const { state } = useAuth()
  const home =
    state.status === 'signed-in'
      ? {
          to: homePathFor(state.user.role),
          label: homePathFor(state.user.role) === DASHBOARD_PATH ? 'Back to dashboard' : 'Back to the assistant',
        }
      : { to: '/login', label: 'Go to sign in' }

  return (
    <StatusScreen
      code="404"
      title="This page isn’t covered"
      actions={
        <Link to={home.to} className={buttonClass('primary')}>
          {home.label}
        </Link>
      }
    >
      <p>The link may be old or mistyped. Your data is fine.</p>
    </StatusScreen>
  )
}
