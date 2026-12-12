import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'

import { useReducedMotion } from './useReducedMotion'

type RevealTag = 'div' | 'section' | 'li' | 'span' | 'article'

interface RevealProps extends HTMLAttributes<HTMLElement> {
  as?: RevealTag
  /** Position in a group: each step waits --stagger (40ms) longer. */
  index?: number
  children: ReactNode
}

/**
 * Fades its content in while it rises 10px, over --dur with the design's easing, once on mount.
 * Give siblings increasing `index` values to stagger them. With reduced motion it only fades.
 */
export function Reveal({ as: Tag = 'div', index = 0, className, style, children, ...rest }: RevealProps) {
  const reduced = useReducedMotion()
  const motion = reduced ? 'cl-fade' : 'cl-reveal'
  const revealStyle = { ...style, '--reveal-index': index } as CSSProperties
  return (
    <Tag {...rest} className={className ? `${motion} ${className}` : motion} style={revealStyle}>
      {children}
    </Tag>
  )
}
