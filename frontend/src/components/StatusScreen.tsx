import type { ReactNode } from 'react'

import { LogoMark } from '../ui/LogoMark'

/** A full-page message in the design's centred card: the 404 and the error screen. */
export function StatusScreen({
  code,
  title,
  children,
  actions,
}: {
  /** Large figure above the title, e.g. "404". */
  code?: string
  title: string
  children: ReactNode
  actions: ReactNode
}) {
  return (
    <main className="grid min-h-screen place-items-center bg-canvas px-4 py-10">
      <div className="cl-reveal flex w-full max-w-[480px] flex-col items-center gap-3.5 rounded-lg border border-line bg-surface px-6 py-10 text-center shadow-card sm:p-12">
        <LogoMark size={44} />
        {code && (
          <p aria-hidden="true" className="text-[64px] leading-none font-light tracking-[-0.03em]">
            {code}
          </p>
        )}
        <h1 className="text-xl font-semibold">{title}</h1>
        <div className="text-sm leading-[1.55] text-ink-2">{children}</div>
        <div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div>
      </div>
    </main>
  )
}
