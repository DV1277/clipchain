// Which clip the share sheet is open for. Screens call openShare and render
// ShareHost, which brings the sheet's code the first time it is asked for.
import { create } from 'zustand'

export interface ShareSubject {
  id: string
  /** What the form starts with: the title the machine or the owner gave it. */
  title: string
  /** Only scored clips that are not demos can ever be in Watch. */
  canWatch: boolean
}

export const useShare = create<{ clip: ShareSubject | null; open: boolean; key: number }>()(() => ({ clip: null, open: false, key: 0 }))

export const openShare = (clip: ShareSubject) => useShare.setState((s) => ({ clip, open: true, key: s.key + 1 }))
export const closeShare = () => useShare.setState({ open: false })
