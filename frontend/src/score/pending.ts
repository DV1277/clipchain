// Hands a video picked on one page (the landing goo) to /score without
// uploading it. It lives in memory, so it survives client-side navigation
// (next/link, router.push) but not a full page load.
let pending: File | null = null

export function setPendingFile(file: File): void {
  pending = file
}

export function takePendingFile(): File | null {
  const file = pending
  pending = null
  return file
}
