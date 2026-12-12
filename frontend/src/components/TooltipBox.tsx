import type { ReactNode } from 'react'

export function TooltipBox({ title, rows, note }: { title: string; rows: [string, ReactNode][]; note?: string }) {
  return (
    <div className="min-w-44 rounded-md border border-black/10 bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold text-ink">{title}</p>
      <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="text-right text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="mt-1.5 border-t border-black/10 pt-1.5 text-amber-800">{note}</p>}
    </div>
  )
}
