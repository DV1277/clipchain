'use client'
// "A new version is ready". The page never refreshes by itself, and this does
// not show while a clip is on its way up.
import { useState } from 'react'
import { useRun } from '@/score/uploader'
import { Button } from '@/ui/Button'
import { applyUpdate } from './register'
import '@/ui/rare.css'
import './pwa.css'

export default function UpdateNotice() {
  const uploading = useRun((s) => s.stage !== 'idle')
  const [later, setLater] = useState(false)
  if (later || uploading) return null

  return (
    <div className="r-root pwa__toast" role="status">
      <p>A new version is ready</p>
      <Button small onClick={applyUpdate}>
        Refresh
      </Button>
      <button type="button" className="pwa__later" onClick={() => setLater(true)}>
        Later
      </button>
    </div>
  )
}
