// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import { DEMO_ACCOUNT } from '../demo'
import { errorBody, json, type Call } from '../test/fakeApi'

const VIEWER = { id: 4, email: DEMO_ACCOUNT.email, role: 'viewer' }

/** Signed out, with a fake API that accepts only the demo login. */
function fakeDemoApi() {
  window.localStorage.clear()
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: Call = {
        path: new URL(String(input)).pathname,
        method: init?.method ?? 'GET',
        authorization: new Headers(init?.headers).get('Authorization'),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      }
      calls.push(call)
      if (call.path === '/api/v1/auth/login') {
        const body = call.body as { email: string; password: string }
        return body.email === DEMO_ACCOUNT.email && body.password === DEMO_ACCOUNT.password
          ? json(200, { access_token: 'access-1', refresh_token: 'refresh-1', token_type: 'bearer', expires_in: 900 })
          : json(401, errorBody('unauthorized', 'Invalid email or password'))
      }
      if (call.path === '/api/v1/auth/me') return json(200, VIEWER)
      return json(503, errorBody('service_unavailable', 'Not needed in this test'))
    }),
  )
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.history.pushState({}, '', '/')
})

describe('demo account', () => {
  it('shows the demo email and password', async () => {
    fakeDemoApi()
    window.history.pushState({}, '', '/login')
    render(<App />)

    const box = await screen.findByRole('region', { name: 'Try the demo' })
    expect(within(box).getByText(DEMO_ACCOUNT.email)).toBeTruthy()
    expect(within(box).getByText(DEMO_ACCOUNT.password)).toBeTruthy()
  })

  it('fills the form without signing in', async () => {
    const calls = fakeDemoApi()
    window.history.pushState({}, '', '/login')
    render(<App />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Fill in the demo account' }))

    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe(DEMO_ACCOUNT.email)
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe(DEMO_ACCOUNT.password)
    expect(calls.filter((c) => c.path === '/api/v1/auth/login')).toHaveLength(0)
  })

  it('signs the viewer in and lands on the dashboard with both nav links', async () => {
    const calls = fakeDemoApi()
    window.history.pushState({}, '', '/login')
    render(<App />)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Fill in the demo account' }))
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Claims overview' })).toBeTruthy()
    expect(window.location.pathname).toBe('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toBeTruthy()
    expect(within(nav).getByRole('link', { name: 'Assistant' })).toBeTruthy()
    expect(screen.getByText('Demo · read-only')).toBeTruthy()
    expect(calls.find((c) => c.path === '/api/v1/auth/login')?.body).toEqual({
      email: DEMO_ACCOUNT.email,
      password: DEMO_ACCOUNT.password,
    })
  })
})

describe('sign-in form', () => {
  it('keeps the wrong-password message and does not leave the page', async () => {
    fakeDemoApi()
    window.history.pushState({}, '', '/login')
    render(<App />)
    const user = userEvent.setup()

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to ClaimLens' })).toBeTruthy()
    await user.type(screen.getByLabelText('Email'), DEMO_ACCOUNT.email)
    await user.type(screen.getByLabelText('Password'), 'not-the-password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect email or password.')
    expect(window.location.pathname).toBe('/login')
  })

  it('keeps Sign in disabled until both fields are filled', async () => {
    fakeDemoApi()
    window.history.pushState({}, '', '/login')
    render(<App />)
    const user = userEvent.setup()

    const submit = (await screen.findByRole('button', { name: 'Sign in' })) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    await user.type(screen.getByLabelText('Email'), 'someone@example.com')
    expect(submit.disabled).toBe(true)
    await user.type(screen.getByLabelText('Password'), 'x')
    expect(submit.disabled).toBe(false)
  })
})
