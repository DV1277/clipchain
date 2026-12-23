'use client'
// Signing in, as sheet contents: wallets first, then Google, Apple, a code by
// email and a passkey. The claim sheet shows the same thing before claiming.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AppleLogo, EnvelopeSimple, Fingerprint, GoogleLogo, WarningCircle } from '@phosphor-icons/react'
import type { SiwsPurpose, SiwsVerifyResponse } from '@shared/account.ts'
import { Button } from '@/ui/Button'
import { TextField } from '@/ui/TextField'
import * as api from './api'
import { canKeepPasskey, isIOS, passkeyName, passkeyQuestion, phantomBrowse } from './device'
import type { SignInReason } from './entry'
import { Handoff } from './Handoff'
import { JoinPrompt, type Join } from './JoinPrompt'
import { useAuthMethods, useMe } from './me'
import { lastUsed, markPasskeyOffered, passkeyOffered, rememberUsed, setPendingSocial, type LastUsed } from './memory'
import { prepareNonce, signInWithWallet, wasCancelled } from './walletActions'
import { OtherWallet, WalletButton, WalletList } from './WalletList'
import { useWallets, type FoundWallet } from './wallet/useWallets'
import { CANCELLED, wordsFor } from './words'

const TITLES: Record<SignInReason, string> = { lock: 'Lock it in', claim: 'Sign in to claim', signin: 'Sign in' }
const LEADS: Partial<Record<SignInReason, string>> = {
  lock: 'That was your one clip before signing in. Sign in to feed the machine more. Your clips come with you.',
  claim: 'Your clip comes with you.',
}

interface Props {
  reason: SignInReason
  /** For 'claim': the clip, so it can be claimed through a link instead. */
  clipId?: string
  onTitle: (title: string) => void
  onDone: () => void
  /** The sign-in already happened (back from Google or Apple): only offer a passkey. */
  offerOnly?: boolean
}

type View = 'choose' | 'email' | 'code' | 'join' | 'passkey'

function Note({ note }: { note: { text: string; bad: boolean } | null }) {
  // Always present, so a screen reader hears the text when it arrives.
  return (
    <div role="status">
      {note && (
        <p className={note.bad ? 'note note--bad' : 'note'}>
          {note.bad && <WarningCircle size={18} weight="bold" aria-hidden />}
          {note.text}
        </p>
      )}
    </div>
  )
}

export function SignIn({ reason, clipId, onTitle, onDone, offerOnly = false }: Props) {
  const client = useQueryClient()
  const methods = useAuthMethods()
  const me = useMe()
  // Signed in already, the wallet is being added to that account.
  const purpose: SiwsPurpose = me.data && !me.data.user.isTemporary ? 'add-wallet' : 'sign-in'
  const wallets = useWallets()
  const [view, setView] = useState<View>(offerOnly ? 'passkey' : 'choose')
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [join, setJoin] = useState<Join | null>(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [last] = useState<LastUsed | null>(lastUsed)
  const root = useRef<HTMLDivElement>(null)
  const first = useRef(true)

  useEffect(() => {
    onTitle(view === 'passkey' ? passkeyQuestion() : view === 'join' ? 'One wallet, two accounts' : view === 'code' ? 'Check your email' : TITLES[reason])
  }, [view, reason, onTitle])

  // A new step takes the focus with it.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    root.current?.querySelector<HTMLElement>('[data-focus], input, button')?.focus()
  }, [view])

  // Wallets arrive after the sheet has taken the focus. Hand it to the first of
  // them, so long as the person has not moved on.
  const [untouched, setUntouched] = useState(true)
  useEffect(() => {
    if (!wallets?.length) return
    if (untouched) root.current?.querySelector<HTMLElement>('.wbtn')?.focus({ preventScroll: true })
    // Once, when they arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallets])

  useEffect(() => {
    if (wallets?.length && !me.isPending) void prepareNonce(purpose).catch(() => {})
  }, [wallets, me.isPending, purpose])

  const fail = useCallback(async (err: unknown) => {
    const cancelled = await wasCancelled(err).catch(() => false)
    setNote(cancelled ? { text: CANCELLED, bad: false } : { text: wordsFor(err), bad: true })
    setBusy(null)
  }, [])

  const run = (key: string, work: () => Promise<void>) => {
    setBusy(key)
    setNote(null)
    work().catch(fail)
  }

  /** Signed in. Refresh everything, then offer a passkey once. */
  const finish = async (used: LastUsed) => {
    rememberUsed(used)
    await client.invalidateQueries()
    const me = await api.getMe().catch(() => null)
    const offer =
      used.kind !== 'passkey' &&
      methods?.passkey &&
      !passkeyOffered() &&
      me &&
      !me.user.isTemporary &&
      !me.methods.some((m) => m.kind === 'passkey') &&
      (await canKeepPasskey())
    setBusy(null)
    if (!offer) return onDone()
    markPasskeyOffered()
    setView('passkey')
  }

  const settle = async (result: SiwsVerifyResponse, used: LastUsed) => {
    if (result.status === 'join_needed') {
      setJoin(result)
      setBusy(null)
      return setView('join')
    }
    await finish(used)
  }

  const pickWallet = (wallet: FoundWallet) =>
    run(wallet.name, async () => {
      const { result } = await signInWithWallet(wallet.handle, purpose)
      await settle(result, { kind: 'wallet', name: wallet.name })
    })

  const social = (provider: 'google' | 'apple') =>
    run(provider, async () => {
      const back = window.location.pathname + window.location.search
      const { url } = await api.socialUrl(provider, back)
      rememberUsed({ kind: provider })
      setPendingSocial({ kind: provider, claimClipId: clipId, at: Date.now() })
      window.location.assign(url)
    })

  const passkey = () =>
    run('passkey', async () => {
      await api.signInPasskey()
      await finish({ kind: 'passkey' })
    })

  const askCode = (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setNote({ text: 'Enter your email address.', bad: true })
    run('email', async () => {
      await api.sendCode(email.trim())
      setCode('')
      setBusy(null)
      setView('code')
      setNote({ text: 'Code sent. It lasts 5 minutes.', bad: false })
    })
  }

  const enterCode = (value: string) => {
    if (busy) return
    if (value.length !== 6) return setNote({ text: 'The code is 6 digits.', bad: true })
    run('code', async () => {
      await api.signInCode(email.trim(), value)
      await finish({ kind: 'email' })
    })
  }

  if (view === 'join' && join) {
    return (
      <div ref={root}>
        <JoinPrompt join={join} onJoined={() => void finish({ kind: 'wallet' })} onKeep={onDone} />
      </div>
    )
  }

  if (view === 'passkey') {
    return (
      <div className="stack" ref={root}>
        <p className="fine">A passkey signs you in with this device. No code, no wallet pop-up.</p>
        <Note note={note} />
        <Button
          wide
          busy={busy ? 'Waiting for your device' : null}
          onClick={() =>
            run('passkey', async () => {
              await api.registerPasskey(passkeyName())
              await client.invalidateQueries({ queryKey: ['me'] })
              onDone()
            })
          }
        >
          Add a passkey
        </Button>
        <Button wide variant="quiet" onClick={onDone}>
          Not now
        </Button>
      </div>
    )
  }

  if (view === 'email' || view === 'code') {
    return (
      <div className="stack" ref={root}>
        {view === 'email' ? (
          <form onSubmit={askCode} noValidate className="stack">
            <label className="input">
              <span>Email</span>
              <input type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <Note note={note} />
            <Button type="submit" wide busy={busy ? 'Sending' : null}>
              Send the code
            </Button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              enterCode(code)
            }}
            noValidate
            className="stack"
          >
            <label className="input">
              <span>6-digit code sent to {email.trim()}</span>
              <input
                className="input__code r-data"
                type="text"
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => {
                  const value = e.target.value.replace(/\D/g, '').slice(0, 6)
                  setCode(value)
                  if (value.length === 6 && value !== code) enterCode(value)
                }}
              />
            </label>
            <Note note={note} />
            <Button type="submit" wide busy={busy === 'code' ? 'Checking' : null}>
              Sign in
            </Button>
            <button type="button" className="plainbtn plainbtn--quiet" onClick={() => askCode()}>
              Send a new code
            </button>
          </form>
        )}
        <button
          type="button"
          className="plainbtn plainbtn--quiet"
          onClick={() => {
            setNote(null)
            setView('choose')
          }}
        >
          Other ways to sign in
        </button>
      </div>
    )
  }

  const canPasskey = methods?.passkey && typeof window.PublicKeyCredential !== 'undefined'
  const noWallets = wallets !== null && wallets.length === 0
  const link = reason === 'claim' && clipId
  // An iPhone browser has no wallets to connect, so the link leads.
  const linkFirst = link && noWallets && isIOS()

  const others: Record<string, ReactNode> = {
    google: methods?.google && (
      <Button key="google" wide variant="quiet" icon={<GoogleLogo size={20} weight="bold" aria-hidden />} busy={busy === 'google' ? 'Opening Google' : null} onClick={() => !busy && social('google')}>
        Google
      </Button>
    ),
    apple: methods?.apple && (
      <Button key="apple" wide variant="quiet" icon={<AppleLogo size={20} weight="bold" aria-hidden />} busy={busy === 'apple' ? 'Opening Apple' : null} onClick={() => !busy && social('apple')}>
        Apple
      </Button>
    ),
    email: methods?.email && (
      <Button
        key="email"
        wide
        variant="quiet"
        icon={<EnvelopeSimple size={20} weight="bold" aria-hidden />}
        onClick={() => {
          if (busy) return
          setNote(null)
          setView('email')
        }}
      >
        Email me a code
      </Button>
    ),
    passkey: canPasskey && (
      <Button key="passkey" wide variant="quiet" icon={<Fingerprint size={20} weight="bold" aria-hidden />} busy={busy === 'passkey' ? 'Waiting for your device' : null} onClick={() => !busy && passkey()}>
        Use a passkey
      </Button>
    ),
  }

  // The last method used goes to the top.
  const lastWallet = last?.kind === 'wallet' ? wallets?.find((w) => w.name === last.name) : undefined
  const lastOther = last && last.kind !== 'wallet' ? others[last.kind] : null
  const listed = lastWallet ? wallets!.filter((w) => w !== lastWallet) : wallets

  return (
    <div className="stack" ref={root} onKeyDown={() => setUntouched(false)} onPointerDown={() => setUntouched(false)}>
      {LEADS[reason] && <p className="fine">{LEADS[reason]}</p>}
      <Note note={note} />
      {lastOther && (
        <div className="lastused">
          <p>Used last time</p>
          {lastOther}
        </div>
      )}
      {lastWallet && (
        <WalletButton wallet={lastWallet} tone="main" busy={busy === lastWallet.name} locked={Boolean(busy)} note="Used last time" onPick={() => pickWallet(lastWallet)} />
      )}
      {linkFirst ? <Handoff clipId={clipId!} /> : <WalletList wallets={listed} busy={busy} locked={Boolean(busy)} onPick={pickWallet} />}
      {noWallets && isIOS() && reason === 'signin' && (
        <a className="r-btn r-btn--uv r-btn--wide" href={phantomBrowse(window.location.href)}>
          <span className="r-btn__face">Open in Phantom</span>
        </a>
      )}
      {!linkFirst && <OtherWallet />}

      {methods && (methods.google || methods.apple || methods.email || canPasskey) && (
        <>
          <p className="or">No wallet? That’s fine</p>
          {Object.entries(others).map(([kind, button]) => (kind === last?.kind ? null : button))}
        </>
      )}

      {link && !linkFirst && (
        <details className="more" onToggle={(e) => setLinkOpen(e.currentTarget.open)}>
          <summary>Claim without signing in</summary>
          {linkOpen && <Handoff clipId={clipId} />}
        </details>
      )}
      <p className="fine">You only need a wallet when you claim a bounty. You can add one later.</p>
    </div>
  )
}
