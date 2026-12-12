import { useCallback, useState } from 'react'

/**
 * For CSS-drawn charts (bars that grow in): `animate` is true until the first draw finishes, so a
 * chart that unmounts and comes back (switching to its table and back) does not draw again. Keep
 * it in a component that stays mounted, and call `onDrawn` from the first bar's animationend.
 */
export function useDrawOnce(): { animate: boolean; onDrawn: () => void } {
  const [drawn, setDrawn] = useState(false)
  const onDrawn = useCallback(() => setDrawn(true), [])
  return { animate: !drawn, onDrawn }
}
