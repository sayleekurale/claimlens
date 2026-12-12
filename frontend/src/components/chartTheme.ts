// Chart colours are design tokens (index.css), passed to the SVG as CSS variables so they follow
// the light/dark theme. The two series are --chart-health (blue) and --chart-home (tan): checked
// with the dataviz palette validator, the pair is well apart for colour-blind and full-colour
// vision in both themes. The design's palette is deliberately soft, below the validator's chroma
// floor, so every chart keeps a legend and a table view.
export const SERIES_1 = 'var(--chart-health)'
export const SERIES_2 = 'var(--chart-home)'
export const INK_MUTED = 'var(--text-3)'
export const GRID = 'var(--line)'
export const AXIS = 'var(--line-strong)'
export const SURFACE = 'var(--surface)'

export const axisTick = { fill: INK_MUTED, fontSize: 12 }
export const CHART_HEIGHT = 260
