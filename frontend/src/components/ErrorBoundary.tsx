import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Button } from '../ui/Button'
import { buttonClass } from '../ui/buttonClass'
import { StatusScreen } from './StatusScreen'

/** The screen shown when a page fails to render. It never shows the error itself. */
export function ErrorScreen() {
  return (
    <StatusScreen
      title="Something went wrong"
      actions={
        <>
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
          {/* A full load, not a client-side move: it starts the app again from a clean state. */}
          <a href="/" className={buttonClass('secondary')}>
            Go to the start
          </a>
        </>
      }
    >
      <p>This page ran into a problem it couldn’t recover from. Your data is fine; reloading usually helps.</p>
    </StatusScreen>
  )
}

/** Catches render errors anywhere below it and shows the error screen instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Kept in the browser console for whoever is debugging; nothing is sent anywhere.
    console.error('Page failed to render', error, info.componentStack)
  }

  render() {
    return this.state.failed ? <ErrorScreen /> : this.props.children
  }
}
