import { useEffect, useId, useRef, useState } from 'react'

import type { User } from '../api/types'
import { useTheme } from '../theme/context'
import type { ThemeChoice } from '../theme/theme'
import { Reveal } from '../motion/Reveal'
import { SegmentedControl } from '../ui/SegmentedControl'

const THEME_OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const satisfies readonly { value: ThemeChoice; label: string }[]

const ROLE_LABEL: Record<User['role'], string> = {
  admin: 'Admin',
  analyst: 'Analyst',
  customer: 'Customer',
  viewer: 'Demo viewer (read-only)',
}

/**
 * The avatar button and the panel it opens: who is signed in, the theme switch and Sign out.
 * A disclosure (button + panel of ordinary controls), closed with Escape or a click outside.
 */
export function AccountMenu({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const { choice, setChoice } = useTheme()
  const panelId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const initial = user.email.charAt(0).toUpperCase()

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label="Account and theme"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex size-8 items-center justify-center rounded-pill bg-surface-2 text-[13px] font-semibold text-ink-2 transition-colors duration-(--dur-fast) ease-standard hover:text-ink motion-reduce:transition-none"
      >
        <span aria-hidden="true">{initial}</span>
      </button>
      {open && (
        <Reveal
          id={panelId}
          className="absolute top-full right-0 z-30 mt-2 w-72 rounded-md border border-line bg-surface p-2 shadow-float"
        >
          <div className="px-2 pt-1 pb-3">
            <p className="truncate text-sm font-semibold text-ink">{user.email}</p>
            <p className="text-[13px] text-ink-3">{ROLE_LABEL[user.role]}</p>
          </div>
          <div className="border-t border-line px-2 pt-3 pb-2">
            <p className="mb-2 text-[13px] font-medium text-ink-2">
              Appearance
            </p>
            <SegmentedControl
              label="Theme"
              options={THEME_OPTIONS}
              value={choice}
              onChange={setChoice}
              itemClassName="px-2"
            />
          </div>
          <div className="mt-1 border-t border-line pt-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onSignOut()
              }}
              className="flex min-h-10 w-full items-center rounded-sm px-2 text-left text-sm font-medium text-ink hover:bg-surface-2"
            >
              Sign out
            </button>
          </div>
        </Reveal>
      )}
    </div>
  )
}
