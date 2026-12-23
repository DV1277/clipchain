'use client'
// Renders the share sheet for whichever clip was asked for on this screen.
import { useEffect } from 'react'
import dynamic from 'next/dynamic'
import { closeShare, useShare } from './store'

const ShareSheet = dynamic(() => import('./ShareSheet'), { ssr: false })

export function ShareHost() {
  const asked = useShare((s) => s.clip !== null)
  // Leaving the screen closes it, so it does not reappear somewhere else.
  useEffect(() => () => useShare.setState({ clip: null, open: false }), [])
  return asked ? <ShareSheet /> : null
}
