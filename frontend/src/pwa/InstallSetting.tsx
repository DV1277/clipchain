'use client'
// One 56px row for the You page. Self-contained: it takes no props.
import { useState } from 'react'
import { Button } from '@/ui/Button'
import { install, useInstall } from './install'
import { InstallSteps } from './InstallSteps'
import '@/ui/rare.css'
import './pwa.css'

export default function InstallSetting() {
  const way = useInstall()
  const [open, setOpen] = useState(false)

  return (
    <section className="pwrows">
      <div className="pwrow">
        <span>Install the app</span>
        {way === 'prompt' && (
          <Button small variant="second" onClick={() => void install()}>
            Install
          </Button>
        )}
        {way === 'ios' && (
          <button type="button" className="plainbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide steps' : 'Show steps'}
          </button>
        )}
        {way === 'installed' && <span className="pwrow__state">Installed</span>}
        {way === 'none' && <span className="pwrow__state">Use your browser’s menu</span>}
      </div>
      {way === 'ios' && open && (
        <div className="pwrows__more">
          <InstallSteps />
        </div>
      )}
    </section>
  )
}
