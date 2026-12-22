/** The green strip that slides past. Decorative, so hidden from screen readers. */
export function Tape({ words }: { words: string[] }) {
  const run = Array(4).fill(words.join(' /// ')).join(' /// ') + ' /// '
  return (
    <div className="r-tape" aria-hidden>
      <div>{run + run}</div>
    </div>
  )
}
