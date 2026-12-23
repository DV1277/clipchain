// The site's own made-up clips (frontend/src/block/samples.ts), served to the
// real screens in place of the API's answer, so every status can be drawn
// without arranging for the server to reach it.
import type { Page } from '@playwright/test'
import { sampleClip, type SampleName } from '../../frontend/src/block/samples.ts'

export type { SampleName }

/** A fixed address per state, shaped like a real clip id. */
const idFor = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`

export async function showSample(page: Page, name: SampleName, index: number) {
  const clip = sampleClip(name, idFor(index))
  await page.route(`**/api/clips/${clip.id}`, (route) => route.fulfill({ json: clip }))
  await page.goto(`/score?clip=${clip.id}`)
  return clip
}

/** An upload this device started and did not finish: what /score keeps for it. */
export async function showHalfUpload(page: Page, { keptCopy = true } = {}) {
  await page.goto('/scoring')
  await page.evaluate(
    (keptCopy) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('clipchain')
        open.onupgradeneeded = () => open.result.createObjectStore('upload')
        open.onsuccess = () => {
          const job = {
            clipId: '00000000-0000-4000-8000-999999999999',
            name: 'storm.mp4',
            size: 41_943_040,
            type: 'video/mp4',
            partSize: 8_388_608,
            partCount: 5,
            done: [1, 2],
            serverTrim: null,
            sourceKey: null,
            uploaded: false,
          }
          const tx = open.result.transaction('upload', 'readwrite')
          tx.objectStore('upload').put({ state: { job, watching: null }, version: 0 }, 'queue')
          // The copy /score keeps so it can resume. These bytes do not play, so
          // the face falls back to the still, as it does for any unplayable file.
          if (keptCopy) {
            const blob = new Blob([new Uint8Array(2048)], { type: 'video/mp4' })
            tx.objectStore('upload').put({ clipId: job.clipId, blob, name: job.name, trim: null, sourceKey: null }, 'clip')
          }
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
        open.onerror = () => reject(open.error)
      }),
    keptCopy,
  )
  await page.goto('/score')
}
