import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'

import { ThemeContext } from './context'
import {
  applyTheme,
  DARK_QUERY,
  readThemeChoice,
  resolveTheme,
  saveThemeChoice,
  systemPrefersDark,
  type ThemeChoice,
} from './theme'

function subscribeToSystem(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(DARK_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(readThemeChoice)
  const prefersDark = useSyncExternalStore(subscribeToSystem, systemPrefersDark, () => false)
  const resolved = resolveTheme(choice, prefersDark)

  // Layout effect: the class changes in the same frame as the choice, with no flash.
  useLayoutEffect(() => applyTheme(resolved), [resolved])

  const setChoice = useCallback((next: ThemeChoice) => {
    saveThemeChoice(next)
    setChoiceState(next)
  }, [])

  const value = useMemo(() => ({ choice, resolved, setChoice }), [choice, resolved, setChoice])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
