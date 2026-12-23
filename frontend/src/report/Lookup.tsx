'use client'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'

/** For someone who kept the number and not the link. */
export function Lookup() {
  const router = useRouter()
  const [ticket, setTicket] = useState('')
  const go = (e: FormEvent) => {
    e.preventDefault()
    const given = ticket.trim().toUpperCase()
    if (given) router.push(`/report/${encodeURIComponent(given)}`)
  }
  return (
    <form className="rep__lookup" onSubmit={go}>
      <label htmlFor="ticket">Already sent one? Your ticket number</label>
      <input id="ticket" className="r-field__control" value={ticket} maxLength={19} placeholder="CC-" autoComplete="off" onChange={(e) => setTicket(e.target.value)} />
      <button type="submit" className="r-btn r-btn--second r-btn--small">
        <span className="r-btn__face">Check</span>
      </button>
    </form>
  )
}
