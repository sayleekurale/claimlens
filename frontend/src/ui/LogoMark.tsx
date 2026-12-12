/** The ClaimLens mark: a lens formed by two arcs, with a single point of focus. Same in both themes. */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="9" fill="#0A6CD6" />
      <path d="M16 5.5C22.5 10 22.5 22 16 26.5C9.5 22 9.5 10 16 5.5Z" fill="#FFFFFF" transform="rotate(45 16 16)" />
      <circle cx="16" cy="16" r="3.4" fill="#0A6CD6" />
    </svg>
  )
}

/** The mark with the word "ClaimLens", as in the header. */
export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-[-0.01em] whitespace-nowrap">ClaimLens</span>
    </span>
  )
}
