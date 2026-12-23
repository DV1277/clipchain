// Where the app can take you; both bars are drawn from this list.
import { Cube, MonitorPlay, UserCircle, VideoCamera, type Icon } from '@phosphor-icons/react'
import { create } from 'zustand'

export const DESTINATIONS: { href: string; tab: string; link: string; icon: Icon; account?: true; watch?: true }[] = [
  // First, and only while the server says Watch is open.
  { href: '/watch', tab: 'Watch', link: 'Watch', icon: MonitorPlay, watch: true },
  { href: '/score', tab: 'Feed', link: 'Feed it', icon: VideoCamera },
  // The top bar shows these two only to someone signed in; the bottom bar always.
  { href: '/chain', tab: 'Chain', link: 'Your chain', icon: Cube, account: true },
  { href: '/you', tab: 'You', link: 'You', icon: UserCircle, account: true },
]

/** The bottom bar hides while picking and watching the machine, and returns for the verdict. */
export const useShell = create<{ verdict: boolean }>()(() => ({ verdict: false }))
