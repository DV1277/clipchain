// A video shared into the installed app from the gallery (Android). The service
// worker receives it and puts it here; /score?shared=1 takes it out.
import { createStore, del, get, set } from 'idb-keyval'

interface Shared {
  blob: Blob
  name: string
  type: string
}

let db: ReturnType<typeof createStore> | null = null
const idb = () => (db ??= createStore('clipchain-shared', 'file'))

export const keepShared = (file: File) => set('file', { blob: file, name: file.name, type: file.type } satisfies Shared, idb())

/** The shared video, once. Null when there is none. */
export async function takeShared(): Promise<File | null> {
  const shared = await get<Shared>('file', idb()).catch(() => undefined)
  if (!shared) return null
  await del('file', idb()).catch(() => {})
  return new File([shared.blob], shared.name, { type: shared.type })
}
