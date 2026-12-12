import type { ReactNode } from 'react'

interface Column {
  header: string
  align?: 'left' | 'right'
}

export function DataTable({ columns, rows, caption }: { columns: Column[]; rows: ReactNode[][]; caption?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-black/10 text-xs text-ink-muted">
            {columns.map((column) => (
              <th
                key={column.header}
                scope="col"
                className={`px-2 py-2 font-medium ${column.align === 'right' ? 'text-right' : 'text-left'}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i} className="border-b border-black/5 last:border-0">
              {cells.map((cell, j) => (
                <td
                  key={j}
                  className={`px-2 py-2 ${columns[j]?.align === 'right' ? 'text-right' : 'text-left'} ${j === 0 ? 'font-medium' : ''}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
