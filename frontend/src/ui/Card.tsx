import type { HTMLAttributes } from 'react'

import { cx } from './cx'

type CardTag = 'div' | 'section' | 'article' | 'aside'

interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: CardTag
}

/** The design's card: surface, hairline border, 20px radius and the card shadow. Padding is up to the caller. */
export function Card({ as: Tag = 'div', className, ...rest }: CardProps) {
  return <Tag {...rest} className={cx('rounded-lg border border-line bg-surface shadow-card', className)} />
}
