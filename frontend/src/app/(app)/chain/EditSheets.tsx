'use client'
// Rename and delete, each in a sheet.
import { FormEvent, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ChainClip } from '@shared/account.ts'
import { Button } from '@/ui/Button'
import { Sheet } from '@/ui/Sheet'
import { TextField } from '@/ui/TextField'
import { formatSol } from '@/lib/text'
import { discard } from '@/score/uploader'
import { hydrateQueue, useQueue } from '@/score/store'
import { deleteClip, renameClip } from '@/session/api'
import { wordsFor } from '@/session/words'
import { blockTitle, toClaim } from './ChainBlock'
import '@/session/session.css'

export interface Editing {
  clip: ChainClip
  kind: 'rename' | 'delete'
  open: boolean
}

function Rename({ clip, onClose }: { clip: ChainClip; onClose: () => void }) {
  const client = useQueryClient()
  const [title, setTitle] = useState(clip.title ?? blockTitle(clip))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!title.trim()) return setError('Give it a title.')
    setBusy(true)
    try {
      await renameClip(clip.id, title.trim())
      await Promise.all([client.invalidateQueries({ queryKey: ['chain'] }), client.invalidateQueries({ queryKey: ['clip', clip.id] })])
      onClose()
    } catch (err) {
      setError(wordsFor(err))
      setBusy(false)
    }
  }
  return (
    <form className="stack" onSubmit={save} noValidate>
      <TextField label="Title" value={title} onChange={setTitle} error={error} maxLength={120} />
      <Button type="submit" wide busy={busy ? 'Saving' : null}>
        Save
      </Button>
      <Button wide variant="quiet" onClick={onClose}>
        Cancel
      </Button>
    </form>
  )
}

function Delete({ clip, onClose, onDeleted }: { clip: ChainClip; onClose: () => void; onDeleted: () => void }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async () => {
    setBusy(true)
    try {
      await deleteClip(clip.id)
      // This device may still be holding the clip it just deleted.
      await hydrateQueue()
      const { job, watching } = useQueue.getState()
      if (job?.clipId === clip.id) discard()
      else if (watching === clip.id) useQueue.setState({ watching: null })
      client.removeQueries({ queryKey: ['clip', clip.id] })
      await client.invalidateQueries({ queryKey: ['chain'] })
      onDeleted()
    } catch (err) {
      setError(wordsFor(err))
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      <p className="ask">{blockTitle(clip)}</p>
      <p className="fine">
        The video, title and result are deleted. If it was paid, the Solana record is public and can’t be removed. We keep the file’s fingerprint so it
        can’t be paid twice.
      </p>
      {toClaim(clip) && <p className="note note--bad">Its {formatSol(clip.payout!.sol)} SOL bounty is unclaimed. Deleting gives that up.</p>}
      {error && (
        <p className="note note--bad" role="alert">
          {error}
        </p>
      )}
      <Button wide variant="danger" busy={busy ? 'Deleting' : null} onClick={remove}>
        Delete block
      </Button>
      <Button wide variant="quiet" onClick={onClose}>
        Keep it
      </Button>
    </div>
  )
}

export default function EditSheet({ editing, onClose, onDeleted }: { editing: Editing; onClose: () => void; onDeleted: () => void }) {
  return (
    <Sheet open={editing.open} onOpenChange={(next) => !next && onClose()} title={editing.kind === 'rename' ? 'Rename' : 'Delete this block?'}>
      <div className="session">
        {editing.kind === 'rename' ? (
          <Rename key={editing.clip.id} clip={editing.clip} onClose={onClose} />
        ) : (
          <Delete key={editing.clip.id} clip={editing.clip} onClose={onClose} onDeleted={onDeleted} />
        )}
      </div>
    </Sheet>
  )
}
