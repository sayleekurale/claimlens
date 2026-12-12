import { vi } from 'vitest'

type Listener = (event: MediaQueryListEvent) => void

/**
 * Replaces window.matchMedia (jsdom has none) with one that answers the dark-scheme and
 * reduced-motion queries from `settings`. `set` changes a setting and notifies listeners, as the
 * browser does when the user changes their system preference.
 */
export function stubMatchMedia(initial: { dark?: boolean; reducedMotion?: boolean } = {}) {
  const settings = { dark: false, reducedMotion: false, ...initial }
  const listeners = new Map<string, Set<Listener>>()
  const matches = (query: string) =>
    (query.includes('prefers-color-scheme: dark') && settings.dark) ||
    (query.includes('prefers-reduced-motion: reduce') && settings.reducedMotion)

  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return matches(query)
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: Listener) => {
        if (!listeners.has(query)) listeners.set(query, new Set())
        listeners.get(query)!.add(listener)
      },
      removeEventListener: (_type: string, listener: Listener) => listeners.get(query)?.delete(listener),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  )

  return {
    set(next: Partial<typeof settings>) {
      Object.assign(settings, next)
      for (const [query, set] of listeners) {
        for (const listener of set) listener({ matches: matches(query), media: query } as MediaQueryListEvent)
      }
    },
  }
}
