'use client'
// Notifications for the You page: this device, then the account's three
// switches. Self-contained: it takes no props.
import { useEffect, useState } from 'react'
import { Button } from '@/ui/Button'
import { getSwitches, pushState, setSwitches, turnOff, turnOn, type PushState, type Switch, type Switches } from './push'
import '@/ui/rare.css'
import './pwa.css'

const KINDS: { id: Switch; label: string }[] = [
  { id: 'scoreReady', label: 'Score ready' },
  { id: 'decided', label: 'A person decided' },
  { id: 'bountySent', label: 'Bounty sent' },
]

const DEVICE: Record<PushState, { state: string; help?: string }> = {
  loading: { state: 'Checking' },
  ready: { state: 'Off on this device' },
  on: { state: 'On for this device' },
  blocked: { state: 'Blocked', help: 'Allow notifications for Clipchain in your browser or phone settings, then come back.' },
  'install-first': { state: 'Install first', help: 'On iPhone, add Clipchain to your Home Screen, then turn them on from there.' },
  unsupported: { state: 'Not supported', help: 'This browser can’t show notifications.' },
  off: { state: 'Not available', help: 'Notifications are switched off right now.' },
}

export default function NotificationsSetting() {
  const [state, setState] = useState<PushState>('loading')
  const [switches, setValues] = useState<Switches | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void pushState()
      .catch((): PushState => 'unsupported')
      .then(setState)
    void getSwitches()
      .then(setValues)
      .catch((err) => (err.status === 401 ? setSignedOut(true) : setError('Couldn’t load your choices. Reload to try again.')))
  }, [])

  const device = async (work: () => Promise<PushState>) => {
    setBusy(true)
    setError(null)
    try {
      setState(await work())
    } catch {
      setError('That didn’t work. Try again.')
    }
    setBusy(false)
  }

  const flip = async (id: Switch, value: boolean) => {
    const before = switches
    setError(null)
    setValues(before && { ...before, [id]: value })
    try {
      setValues(await setSwitches({ [id]: value }))
    } catch {
      setValues(before)
      setError('Couldn’t save that. Try again.')
    }
  }

  const { state: words, help } = DEVICE[state]

  return (
    <section className="pwrows" aria-labelledby="notify-title">
      <div className="pwrow">
        <span>
          <span id="notify-title">Notifications</span>
          <small role="status">{words}</small>
        </span>
        {state === 'ready' && (
          <Button small variant="second" busy={busy ? 'Turning on' : null} onClick={() => void device(turnOn)}>
            Turn on
          </Button>
        )}
        {state === 'on' && (
          <button
            type="button"
            className="plainbtn"
            disabled={busy}
            onClick={() => void device(async () => (await turnOff(), 'ready'))}
          >
            Turn off
          </button>
        )}
      </div>
      {help && <p className="pwrows__more pwa__note">{help}</p>}
      {switches &&
        KINDS.map(({ id, label }) => (
          <label key={id} className="pwrow pwrow--sub">
            <span>{label}</span>
            <input type="checkbox" role="switch" className="pwswitch" checked={switches[id]} onChange={(e) => void flip(id, e.target.checked)} />
          </label>
        ))}
      {error && (
        <p role="alert" className="pwrows__more pwa__error">
          {error}
        </p>
      )}
      <p className="pwrows__more pwa__note">
        {signedOut ? 'Sign in to choose what you hear about.' : 'Nothing promotional. Your choices apply to every device you use.'}
      </p>
    </section>
  )
}
