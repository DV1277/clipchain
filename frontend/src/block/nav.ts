// Where the app can take you. Watch joins this list when it exists; both bars
// are drawn from it.
import { Cube, UserCircle, VideoCamera, type Icon } from '@phosphor-icons/react'
import { create } from 'zustand'

export const DESTINATIONS: { href: string; tab: string; link: string; icon: Icon; account?: true }[] = [
  { href: '/score', tab: 'Feed', link: 'Feed it', icon: VideoCamera },
  // The top bar shows these two only to someone signed in; the bottom bar always.
  { href: '/chain', tab: 'Chain', link: 'Your chain', icon: Cube, account: true },
  { href: '/you', tab: 'You', link: 'You', icon: UserCircle, account: true },
]

/** The bottom bar hides while picking and watching the machine, and returns for the verdict. */
export const useShell = create<{ verdict: boolean }>()(() => ({ verdict: false }))
