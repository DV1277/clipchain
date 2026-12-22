// Names the video a person picked, before any trimming, so two picks cut from
// one long video share a name and only the first is scored. The algorithm is
// documented on SOURCE_KEY in shared/flow.ts; the server computes it the same way.
import { SOURCE_KEY } from '../../../shared/flow.ts'

/** Reads 12 MiB at most, however large the file is, so a phone can do it. */
export async function sourceKey(file: Blob): Promise<string> {
  const { prefix, windowBytes, wholeFileUpTo } = SOURCE_KEY
  const middle = Math.floor(file.size / 2) - windowBytes / 2
  const windows =
    file.size <= wholeFileUpTo
      ? [file]
      : [file.slice(0, windowBytes), file.slice(middle, middle + windowBytes), file.slice(file.size - windowBytes)]
  // A Blob of slices is only a list until it is read here.
  const bytes = await new Blob([`${prefix}${file.size}:`, ...windows]).arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

// A file made again from the copy this device kept (Try again) is not the video
// that was picked, so it carries the original's name with it.
const carried = new WeakMap<Blob, string>()

export const carrySource = (file: Blob, key: string) => void carried.set(file, key)

/** Null when this browser cannot work it out (no secure context, or the file has gone). */
export async function sourceOf(file: Blob): Promise<string | null> {
  return carried.get(file) ?? sourceKey(file).catch(() => null)
}
