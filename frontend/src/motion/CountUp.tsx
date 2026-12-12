import { useCountUp } from './useCountUp'

interface CountUpProps {
  value: number
  format?: (value: number) => string
  className?: string
}

const defaultFormat = (value: number) => Math.round(value).toLocaleString('en-US')

/** A number that counts up once (see useCountUp), in tabular numerals so it does not jitter. */
export function CountUp({ value, format = defaultFormat, className }: CountUpProps) {
  const shown = useCountUp(value)
  return <span className={className ? `tabular-nums ${className}` : 'tabular-nums'}>{format(shown)}</span>
}
