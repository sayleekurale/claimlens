// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { fakeApi } from '../test/fakeApi'

function renderAt(path: string) {
  window.history.pushState({}, '', path)
  return render(<App />)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage.clear()
  window.history.pushState({}, '', '/')
})

describe('404', () => {
  it('shows the not-found page for an unknown path, instead of redirecting', async () => {
    window.localStorage.clear()
    renderAt('/no-such-page')

    expect(await screen.findByRole('heading', { level: 1, name: 'This page isn’t covered' })).toBeTruthy()
    expect(screen.getByText('The link may be old or mistyped. Your data is fine.')).toBeTruthy()
    expect(window.location.pathname).toBe('/no-such-page')
    // Signed out: the way back is to sign in.
    expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/login')
  })

  it.each([
    ['viewer', 'Back to dashboard', '/'],
    ['analyst', 'Back to dashboard', '/'],
    ['customer', 'Back to the assistant', '/assistant'],
  ] as const)('sends a signed-in %s back to their start page', async (role, label, href) => {
    fakeApi(role)
    renderAt('/claims/123')

    const link = await screen.findByRole('link', { name: label })
    expect(link.getAttribute('href')).toBe(href)
  })
})

describe('error screen', () => {
  function Broken(): never {
    throw new Error('secret stack detail')
  }

  it('replaces a page that fails to render, without showing the error', () => {
    // React and the boundary both report the error to the console; keep the test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Go to the start' }).getAttribute('href')).toBe('/')
    expect(screen.queryByText(/secret stack detail/)).toBeNull()
  })

  it('renders its children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>All good</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('All good')).toBeTruthy()
    expect(screen.queryByText('Something went wrong')).toBeNull()
  })
})
