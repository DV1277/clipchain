'use client'
// You: handle, ways to sign in, wallets, the app, and your data. Plain rows.
import { FormEvent, ReactNode, Ref, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { MeResponse, SignInMethod } from '@shared/account.ts'
import { Button } from '@/ui/Button'
import { HoldButton } from '@/ui/HoldButton'
import { TextField } from '@/ui/TextField'
import { formatSol } from '@/lib/text'
import InstallSetting from '@/pwa/InstallSetting'
import NotificationsSetting from '@/pwa/NotificationsSetting'
import { API_BASE } from '@/score/api'
import { AddWallets } from '@/session/AddWallets'
import * as api from '@/session/api'
import { passkeyName, shortAddress } from '@/session/device'
import { openSignIn } from '@/session/entry'
import { useAuthMethods, useForgetAccount, useMe } from '@/session/me'
import { setPendingSocial } from '@/session/memory'
import { wasCancelled } from '@/session/walletActions'
import { CANCELLED, wordsFor } from '@/session/words'
import '@/session/session.css'
import './you.css'

/** The row that had the focus may be gone: hand it to the group it was in. */
const keepFocus = (from: HTMLElement | null) => {
  const heading = from?.closest('section')?.querySelector<HTMLElement>('h2')
  setTimeout(() => {
    if (document.activeElement === document.body) heading?.focus({ preventScroll: true })
  }, 100)
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="you__group">
      <h2 tabIndex={-1}>{title}</h2>
      <ul>{children}</ul>
    </section>
  )
}

function Row({ label, value, children, below }: { label: ReactNode; value?: ReactNode; children?: ReactNode; below?: ReactNode }) {
  return (
    <li>
      <div className="you__row">
        <span className="you__label">{label}</span>
        {value && <span className="you__value r-data">{value}</span>}
        {children && <span className="you__acts">{children}</span>}
      </div>
      {below && <div className="you__below">{below}</div>}
    </li>
  )
}

/** A small text action. `about` names what it acts on, for screen readers. */
function Act({ children, about, bad, onClick, ...rest }: { children: string; about?: string; bad?: boolean; onClick: () => void; ref?: Ref<HTMLButtonElement>; 'aria-expanded'?: boolean }) {
  return (
    <button type="button" className={bad ? 'you__act you__act--bad' : 'you__act'} onClick={onClick} {...rest}>
      {children}
      {about && <span className="r-vh"> {about}</span>}
    </button>
  )
}

function Err({ children }: { children: string | null }) {
  return (
    <div role="status">
      {children && <p className={children === CANCELLED ? 'note' : 'note note--bad'}>{children}</p>}
    </div>
  )
}

function Handle({ me }: { me: MeResponse }) {
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(me.user.handle ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = useRef<HTMLButtonElement>(null)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      client.setQueryData(['me'], await api.setHandle(value))
      setEditing(false)
      change.current?.focus()
    } catch (err) {
      setError(wordsFor(err))
    }
    setBusy(false)
  }

  return (
    <Row
      label="Handle"
      value={me.user.handle ? `@${me.user.handle}` : 'Not chosen'}
      below={
        editing && (
          <form className="stack" onSubmit={save} noValidate>
            <TextField label="Your handle" value={value} onChange={(v) => setValue(v.toLowerCase())} hint="3 to 20 characters: a to z, 0 to 9 and _. It’s public." error={error} maxLength={20} />
            <Button type="submit" small busy={busy ? 'Saving' : null}>
              Save
            </Button>
          </form>
        )
      }
    >
      <Act
        ref={change}
        aria-expanded={editing}
        about="handle"
        onClick={() => {
          setEditing((v) => !v)
          setError(null)
          setValue(me.user.handle ?? '')
        }}
      >
        {editing ? 'Cancel' : me.user.handle ? 'Change' : 'Choose'}
      </Act>
    </Row>
  )
}

/** A row that asks before it removes. */
function Removable({ label, value, about, warning, remove, extra }: { label: string; value?: string; about: string; warning: string; remove: () => Promise<unknown>; extra?: ReactNode }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ask = useRef<HTMLButtonElement>(null)
  const stop = () => {
    setAsking(false)
    ask.current?.focus()
  }
  return (
    <Row
      label={label}
      value={value}
      below={
        (asking || error) && (
          <div className="stack">
            {asking && (
              <>
                <p className="fine">{warning}</p>
                <div className="you__confirm">
                  <Button
                    small
                    variant="danger"
                    busy={busy ? 'Removing' : null}
                    onClick={async () => {
                      const from = ask.current
                      setBusy(true)
                      setError(null)
                      try {
                        await remove()
                        keepFocus(from)
                      } catch (err) {
                        setError(wordsFor(err))
                        from?.focus()
                      }
                      setBusy(false)
                      setAsking(false)
                    }}
                  >
                    Remove
                  </Button>
                  <Button small variant="quiet" onClick={stop}>
                    Keep it
                  </Button>
                </div>
              </>
            )}
            <Err>{error}</Err>
          </div>
        )
      }
    >
      {extra}
      <Act
        ref={ask}
        bad
        about={about}
        aria-expanded={asking}
        onClick={() => {
          setError(null)
          setAsking(true)
        }}
      >
        Remove
      </Act>
    </Row>
  )
}

const METHOD_NAMES: Record<SignInMethod['kind'], string> = { wallet: 'Wallet', google: 'Google', apple: 'Apple', email: 'Email', passkey: 'Passkey' }

function Methods({ me }: { me: MeResponse }) {
  const client = useQueryClient()
  const config = useAuthMethods()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [canPasskey, setCanPasskey] = useState(false)
  useEffect(() => setCanPasskey(typeof window.PublicKeyCredential !== 'undefined'), [])

  const add = async (key: string, work: () => Promise<void>) => {
    if (busy) return
    setBusy(key)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError((await wasCancelled(err).catch(() => false)) ? CANCELLED : wordsFor(err))
    }
    setBusy(null)
  }

  const link = (provider: 'google' | 'apple') =>
    add(provider, async () => {
      const { url } = await api.socialUrl(provider, '/you', true)
      setPendingSocial(null)
      window.location.assign(url)
    })

  const listed = me.methods.filter((m) => m.kind !== 'wallet')
  const has = (kind: SignInMethod['kind']) => me.methods.some((m) => m.kind === kind)

  return (
    <Group title="Sign-in methods">
      {listed.map((method) =>
        method.kind === 'email' ? (
          <Row key="email" label="Email" value={method.label} />
        ) : (
          <Removable
            key={`${method.kind}:${method.id}`}
            label={METHOD_NAMES[method.kind]}
            value={method.label === METHOD_NAMES[method.kind] ? undefined : method.label}
            about={`${METHOD_NAMES[method.kind]} ${method.label}`}
            warning={`You won’t be able to sign in with ${method.kind === 'passkey' ? 'this passkey' : METHOD_NAMES[method.kind]} any more.`}
            remove={async () => client.setQueryData(['me'], await api.removeMethod(method.kind, method.id))}
          />
        ),
      )}
      {config?.passkey && canPasskey && (
        <Row label="Add a passkey">
          <Act
            onClick={() =>
              void add('passkey', async () => {
                await api.registerPasskey(passkeyName())
                await client.invalidateQueries({ queryKey: ['me'] })
              })
            }
          >
            {busy === 'passkey' ? 'Waiting' : 'Add'}
          </Act>
        </Row>
      )}
      {config?.google && !has('google') && (
        <Row label="Add Google">
          <Act about="Google" onClick={() => void link('google')}>
            {busy === 'google' ? 'Opening' : 'Add'}
          </Act>
        </Row>
      )}
      {config?.apple && !has('apple') && (
        <Row label="Add Apple">
          <Act about="Apple" onClick={() => void link('apple')}>
            {busy === 'apple' ? 'Opening' : 'Add'}
          </Act>
        </Row>
      )}
      <li>
        <Err>{error}</Err>
      </li>
      {me.wallets.length > 0 && <li className="you__aside">Your wallets, below, sign you in too.</li>}
    </Group>
  )
}

function Wallets({ me }: { me: MeResponse }) {
  const client = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  const refresh = () => client.invalidateQueries({ queryKey: ['me'] })

  return (
    <Group title="Wallets">
      {me.wallets.map((w) => (
        <Removable
          key={w.address}
          label={shortAddress(w.address)}
          value={w.isPrimary ? 'Main' : undefined}
          about={`wallet ${shortAddress(w.address)}`}
          warning="You won’t be able to sign in with this wallet or be paid to it."
          remove={async () => {
            await api.removeWallet(w.address)
            await refresh()
          }}
          extra={
            !w.isPrimary && (
              <Act
                about={`${shortAddress(w.address)} the main wallet`}
                onClick={() => {
                  setError(null)
                  api.makeMain(w.address).then(refresh, (err) => setError(wordsFor(err)))
                }}
              >
                Make main
              </Act>
            )
          }
        />
      ))}
      <Row
        label="Add a wallet"
        below={
          adding && (
            <AddWallets
              onAdded={() => {
                setAdding(false)
                add.current?.focus()
              }}
              none={() => <p className="fine">No wallet found in this browser. On a phone, open Clipchain inside Phantom.</p>}
            />
          )
        }
      >
        <Act ref={add} about="wallet" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          {adding ? 'Cancel' : 'Add'}
        </Act>
      </Row>
      <li>
        <Err>{error}</Err>
      </li>
    </Group>
  )
}

function DeleteAccount({ temporary }: { temporary: boolean }) {
  const forget = useForgetAccount()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const owed = useQuery({ queryKey: ['chain', 'owed'], queryFn: () => api.getChain('to_claim', null, 1), enabled: open })
  const label = temporary ? 'Delete my data' : 'Delete my account'

  return (
    <Row
      label={label}
      below={
        open && (
          <div className="stack you__delete">
            <p>
              This deletes {temporary ? 'your clip' : 'your account, your ways to sign in and every clip'}: video, title and result. Payments already made stay
              on Solana, which is public and can’t be edited. We keep each file’s fingerprint so it can’t be paid twice. You can’t undo this.
            </p>
            {Boolean(owed.data?.unclaimed.count) && (
              <p className="note note--bad">You have {formatSol(owed.data!.unclaimed.sol)} SOL unclaimed. Deleting gives that up.</p>
            )}
            <HoldButton
              key={tries}
              busy={busy ? 'Deleting' : null}
              onConfirm={async () => {
                setBusy(true)
                setError(null)
                try {
                  await api.deleteMe()
                  await forget()
                  window.location.assign('/score')
                } catch (err) {
                  setError(wordsFor(err))
                  setBusy(false)
                  setTries((n) => n + 1)
                }
              }}
            >
              Hold to delete
            </HoldButton>
            <Button wide variant="quiet" onClick={() => !busy && setOpen(false)}>
              Keep it
            </Button>
            <Err>{error}</Err>
          </div>
        )
      }
    >
      <Act bad about={temporary ? 'data' : 'account'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? 'Cancel' : 'Delete'}
      </Act>
    </Row>
  )
}

function Session() {
  const forget = useForgetAccount()
  const [busy, setBusy] = useState<'one' | 'all' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const out = async (all: boolean) => {
    if (busy) return
    setBusy(all ? 'all' : 'one')
    setError(null)
    try {
      if (all) await api.revokeSessions()
      await api.signOut()
      await forget()
    } catch (err) {
      setError(wordsFor(err))
    }
    setBusy(null)
  }
  return (
    <>
      <Row label="Sign out">
        <Act onClick={() => void out(false)}>{busy === 'one' ? 'Signing out' : 'Sign out'}</Act>
      </Row>
      <Row label="Sign out everywhere" below={error && <Err>{error}</Err>}>
        <Act about="everywhere" onClick={() => void out(true)}>
          {busy === 'all' ? 'Signing out' : 'Sign out'}
        </Act>
      </Row>
    </>
  )
}

export function You() {
  const me = useMe()
  const data = me.data
  const real = data && !data.user.isTemporary

  return (
    <div className="you">
      <h1 className="r-big">You</h1>

      {me.error ? (
        <div className="stack">
          <p role="alert">{wordsFor(me.error)}</p>
          <Button onClick={() => void me.refetch()}>Try again</Button>
        </div>
      ) : data === undefined ? (
        <div className="r-skeleton sheetskel" role="status" aria-label="Fetching your account" />
      ) : real ? (
        <>
          <Group title="Profile">
            <Handle me={data} />
          </Group>
          <Methods me={data} />
          <Wallets me={data} />
        </>
      ) : (
        <div className="stack you__out">
          <p>{data ? 'You’re not signed in yet. Sign in to keep your clip and choose a handle.' : 'Sign in to set up your handle and wallets.'}</p>
          <Button wide onClick={() => openSignIn(data ? 'lock' : 'signin')}>
            {data ? 'Lock it in' : 'Sign in'}
          </Button>
        </div>
      )}

      <Group title="App">
        <li className="you__pwa">
          <NotificationsSetting />
        </li>
        <li className="you__pwa">
          <InstallSetting />
        </li>
      </Group>

      {data && (
        <Group title="Your data">
          <Row label="Download my data">
            <a className="you__act" href={`${API_BASE}/me/export`} download>
              Download<span className="r-vh"> my data</span>
            </a>
          </Row>
          {real && <Session />}
          <DeleteAccount temporary={!real} />
        </Group>
      )}
    </div>
  )
}
