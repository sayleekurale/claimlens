import type { ReactNode } from 'react'

import { ApiError } from '../api'
import { Button } from '../ui/Button'
import { Skeleton } from '../ui/Skeleton'

/** The design's soft message panel, used for empty and error states inside a card. */
function MessagePanel({ title, children, role }: { title: string; children?: ReactNode; role?: 'alert' }) {
  return (
    <div role={role} className="flex flex-col items-start gap-2 rounded-[16px] bg-surface-2 p-5">
      <h3 className="text-[17px] font-semibold">{title}</h3>
      {children}
    </div>
  )
}

export function CardError({ what, error, onRetry }: { what: string; error: Error; onRetry: () => void }) {
  return (
    <MessagePanel title={`Couldn’t load ${what}`} role="alert">
      <p className="text-sm leading-[1.55] text-ink-2">{describeError(error)}</p>
      <Button variant="secondary" onClick={onRetry} className="mt-2 text-sm font-medium">
        Try again
      </Button>
    </MessagePanel>
  )
}

export function CardEmpty({ title, message }: { title: string; message: string }) {
  return (
    <MessagePanel title={title}>
      <p className="text-sm leading-[1.55] text-ink-2">{message}</p>
    </MessagePanel>
  )
}

function describeError(error: Error): string {
  if (error instanceof ApiError && error.status >= 500) return 'The server had a problem. Try again in a moment.'
  return error.message
}

/** Placeholder for a chart card body: a short label bar and the chart area. */
export function ChartSkeleton({ label, height = 'h-[180px] sm:h-[240px]' }: { label: string; height?: string }) {
  return (
    <div role="status" aria-label={`Loading ${label}`} className="flex flex-col gap-3.5">
      <Skeleton className="h-3 w-[30%]" />
      <Skeleton className={`w-full ${height}`} />
    </div>
  )
}
