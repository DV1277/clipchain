'use client'
import { useCallback, useState } from 'react'
import { Sheet } from '@/ui/Sheet'
import { closeSignIn, useSheets, type SignInAsk } from './entry'
import { SignIn } from './SignIn'
import './session.css'

function Ask({ ask, open }: { ask: SignInAsk; open: boolean }) {
  const [title, setTitle] = useState('Sign in')
  const done = useCallback(() => {
    closeSignIn()
    ask.onDone?.()
  }, [ask])
  return (
    <Sheet open={open} onOpenChange={(next) => !next && closeSignIn()} title={title}>
      <div className="session">
        <SignIn reason={ask.reason} onTitle={setTitle} onDone={done} offerOnly={ask.passkey} />
        <button type="button" className="plainbtn plainbtn--quiet session__close" onClick={closeSignIn}>
          Close
        </button>
      </div>
    </Sheet>
  )
}

export default function SignInSheet() {
  const ask = useSheets((s) => s.signIn)
  const open = useSheets((s) => s.signInOpen)
  return ask ? <Ask key={ask.key} ask={ask} open={open} /> : null
}
