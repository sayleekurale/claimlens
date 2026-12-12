import { cx } from './cx'

/**
 * A placeholder block while content loads, with a soft highlight sweeping across it (still with
 * reduced motion). Hidden from assistive technology: put role="status" and a label such as
 * "Loading dashboard" on the region that contains the skeletons.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('cl-skeleton rounded-[6px]', className)} />
}
