import { cx } from './cx'

export type ButtonVariant = 'primary' | 'secondary'

const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-[22px] text-[15px] font-semibold ' +
  'transition-[background-color,border-color,transform,box-shadow] duration-(--dur-fast) ease-standard ' +
  'active:scale-[0.98] focus-visible:shadow-focus focus-visible:outline-none ' +
  'disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100 ' +
  'motion-reduce:transition-none motion-reduce:active:scale-100'

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'border-accent bg-accent text-white hover:border-accent-hover hover:bg-accent-hover active:border-accent-press active:bg-accent-press',
  secondary: 'border-line-strong bg-surface text-ink hover:bg-surface-2',
}

/** Classes for a button-styled element, for links that should look like buttons. */
export function buttonClass(variant: ButtonVariant = 'primary', className?: string): string {
  return cx(BASE, VARIANTS[variant], className)
}
