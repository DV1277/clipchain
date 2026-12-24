// Kept apart from waiting.ts, so that asking "is a clip waiting?" on every page
// does not load the store and its libraries.
export const WAITING_DB = 'clipchain-waiting'

let inMemory = false
/** A clip is being held in this tab, which storage may have refused to keep. */
export const holding = () => {
  inMemory = true
}

/** False only when there is certainly nothing to send. */
export async function mayBeWaiting(): Promise<boolean> {
  if (inMemory || !indexedDB.databases) return true
  return (await indexedDB.databases()).some((db) => db.name === WAITING_DB)
}
