// Where the app can take you. Watch, Your chain and You join this list when
// they exist; both bars are drawn from it.
import { VideoCamera, type Icon } from '@phosphor-icons/react'
import { create } from 'zustand'

export const DESTINATIONS: { href: string; tab: string; link: string; icon: Icon }[] = [
  { href: '/score', tab: 'Feed', link: 'Feed it', icon: VideoCamera },
]

/** The bottom bar hides while picking and watching the machine, and returns for the verdict. */
export const useShell = create<{ verdict: boolean }>()(() => ({ verdict: false }))
