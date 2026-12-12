// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import indexHtml from '../../index.html?raw'
import App from '../App'
import { fakeApi } from '../test/fakeApi'
import { stubMatchMedia } from '../test/matchMedia'
import { useTheme } from './context'
import { THEME_STORAGE_KEY } from './theme'
import { ThemeProvider } from './ThemeProvider'

const root = document.documentElement
const isDark = () => root.classList.contains('dark')

function Probe() {
  const { choice, resolved } = useTheme()
  return <p>{`${choice}:${resolved}`}</p>
}

beforeEach(() => {
  window.localStorage.clear()
  root.classList.remove('dark')
  root.style.colorScheme = ''
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage.clear()
  window.history.pushState({}, '', '/')
})

describe('default: follow the system', () => {
  it.each([
    [true, 'system:dark'],
    [false, 'system:light'],
  ])('with nothing saved and a dark system = %s, resolves to %s', (dark, expected) => {
    stubMatchMedia({ dark })
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    expect(screen.getByText(expected)).toBeTruthy()
    expect(isDark()).toBe(dark)
    expect(root.style.colorScheme).toBe(dark ? 'dark' : 'light')
  })

  it('follows the system when it changes while the page is open', () => {
    const media = stubMatchMedia({ dark: false })
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(isDark()).toBe(false)

    act(() => media.set({ dark: true }))

    expect(screen.getByText('system:dark')).toBeTruthy()
    expect(isDark()).toBe(true)
  })

  it('falls back to the system when storage cannot be read or written', () => {
    stubMatchMedia({ dark: true })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    expect(screen.getByText('system:dark')).toBeTruthy()
  })
})

describe('choosing a theme in the account menu', () => {
  async function openMenu() {
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Account and theme' }))
    return { user, theme: screen.getByRole('group', { name: 'Theme' }) }
  }

  it('saves the choice, applies it, and keeps it on the next visit', async () => {
    stubMatchMedia({ dark: false })
    fakeApi('analyst')
    window.history.pushState({}, '', '/assistant')
    const first = render(<App />)

    const { user, theme } = await openMenu()
    expect(within(theme).getByRole('button', { name: 'System' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(within(theme).getByRole('button', { name: 'Dark' }))

    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(isDark()).toBe(true)
    expect(within(theme).getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true')

    // A new page load: the saved choice wins over the (light) system setting.
    first.unmount()
    root.classList.remove('dark')
    render(<App />)
    const again = await openMenu()
    expect(within(again.theme).getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true')
    expect(isDark()).toBe(true)
  })

  it('a saved light choice stays light when the system is dark', async () => {
    stubMatchMedia({ dark: true })
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light')
    fakeApi('customer')
    window.history.pushState({}, '', '/assistant')
    render(<App />)

    await openMenu()
    expect(isDark()).toBe(false)
  })
})

describe('the inline script in index.html (runs before first paint)', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? ''

  it('uses the same storage key as the app', () => {
    expect(script).toContain(`'${THEME_STORAGE_KEY}'`)
  })

  it.each([
    ['dark', false, true],
    ['light', true, false],
    [null, true, true],
    [null, false, false],
    ['nonsense', true, true],
  ])('saved %s with a dark system = %s gives dark = %s', (saved, systemDark, expected) => {
    stubMatchMedia({ dark: systemDark })
    if (saved) window.localStorage.setItem(THEME_STORAGE_KEY, saved)

    new Function(script)()

    expect(isDark()).toBe(expected)
    expect(root.style.colorScheme).toBe(expected ? 'dark' : 'light')
  })
})
