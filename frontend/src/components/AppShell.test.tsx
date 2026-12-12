// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import type { UserRole } from '../api/types'
import { fakeApi } from '../test/fakeApi'

function renderAt(path: string) {
  window.history.pushState({}, '', path)
  return render(<App />)
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.history.pushState({}, '', '/')
})

describe('header navigation per role', () => {
  it.each(['admin', 'analyst', 'viewer'] as const)('%s gets Dashboard and Assistant, with the current page marked', async (role) => {
    fakeApi(role)
    renderAt('/assistant')

    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Dashboard', 'Assistant'])
    expect(within(nav).getByRole('link', { name: 'Assistant' }).getAttribute('aria-current')).toBe('page')
    expect(within(nav).getByRole('link', { name: 'Dashboard' }).getAttribute('aria-current')).toBeNull()
  })

  it('customers get no page switch, since the assistant is their only page', async () => {
    fakeApi('customer')
    renderAt('/assistant')

    expect(await screen.findByRole('heading', { level: 1, name: 'Policy assistant' })).toBeTruthy()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Dashboard' })).toBeNull()
  })

  it.each([
    ['viewer', true],
    ['admin', false],
    ['analyst', false],
    ['customer', false],
  ] as Array<[UserRole, boolean]>)('%s sees the "Demo · read-only" label: %s', async (role, shown) => {
    fakeApi(role)
    renderAt('/assistant')

    await screen.findByRole('button', { name: 'Account and theme' })
    expect(screen.queryByText('Demo · read-only') !== null).toBe(shown)
  })
})

describe('account menu', () => {
  it('opens from the avatar, closes with Escape and returns focus to the avatar', async () => {
    fakeApi('analyst')
    renderAt('/assistant')
    const user = userEvent.setup()
    const avatar = await screen.findByRole('button', { name: 'Account and theme' })

    expect(avatar.getAttribute('aria-expanded')).toBe('false')
    await user.click(avatar)
    expect(avatar.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('analyst@example.test')).toBeTruthy()

    await user.keyboard('{Escape}')
    expect(avatar.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(document.activeElement).toBe(avatar)
  })

  it('signs out from the menu', async () => {
    const api = fakeApi('viewer', (call) => (call.path === '/api/v1/auth/logout' ? new Response(null, { status: 204 }) : undefined))
    renderAt('/assistant')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Account and theme' }))
    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
    expect(api.calls.some((call) => call.path === '/api/v1/auth/logout')).toBe(true)
  })
})
