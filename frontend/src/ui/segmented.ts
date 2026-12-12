import { cx } from './cx'

/** The pill track the options sit in. Shared with the header's page switch, which uses links. */
export const segmentedTrackClass = 'flex gap-[2px] rounded-md bg-surface-2 p-[3px]'

/** One option: the selected one is raised on a surface "chip". */
export function segmentedItemClass(selected: boolean, className?: string): string {
  return cx(
    'flex min-h-8 flex-1 basis-0 items-center justify-center rounded-[9px] px-5 text-sm whitespace-nowrap',
    'transition-[background-color,color,box-shadow] duration-(--dur-fast) ease-standard motion-reduce:transition-none',
    selected ? 'bg-surface font-semibold text-ink shadow-card' : 'font-medium text-ink-2 hover:text-ink',
    className,
  )
}

/** Tighter options for controls inside a card. */
export const segmentedCompactItem = 'px-3 text-[13px]'
