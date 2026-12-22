/** Two chain links closing on each other: the clip is locked. Decoration only. */
export function ChainSnap({ still = false }: { still?: boolean }) {
  return (
    <svg className="snap" data-still={still || undefined} viewBox="0 0 96 44" width="96" height="44" aria-hidden>
      <rect className="snap__a" x="4" y="10" width="52" height="24" rx="12" />
      <rect className="snap__b" x="40" y="10" width="52" height="24" rx="12" />
    </svg>
  )
}
