// The extra fields of a copyright report, as 17 U.S.C. 512(c)(3)(A) lists them.
// The material complained of is the form's own link to the clip.
import { useId } from 'react'
import type { CopyrightClaim } from '@shared/watch.ts'
import { TextField } from '@/ui/TextField'
import { TickBox } from '@/ui/TickBox'

export type ClaimDraft = { [K in keyof CopyrightClaim]: CopyrightClaim[K] extends true ? boolean : string }
export type ClaimField = keyof CopyrightClaim

export const EMPTY_CLAIM: ClaimDraft = { signature: '', work: '', name: '', address: '', phone: '', email: '', goodFaith: false, accurate: false }

const MISSING: Record<ClaimField, string> = {
  work: 'Say which work is yours.',
  name: 'Give your name.',
  address: 'Give a postal address.',
  phone: 'Give a phone number.',
  email: 'Give an email address.',
  goodFaith: 'Tick this to send a copyright report.',
  accurate: 'Tick this to send a copyright report.',
  signature: 'Type your full name to sign.',
}

export function claimErrors(claim: ClaimDraft): Partial<Record<ClaimField, string>> {
  const out: Partial<Record<ClaimField, string>> = {}
  for (const field of Object.keys(MISSING) as ClaimField[]) {
    const value = claim[field]
    if (typeof value === 'string' ? !value.trim() : !value) out[field] = MISSING[field]
  }
  if (!out.email && !/^\S+@\S+\.\S+$/.test(claim.email.trim())) out.email = 'Check the email address.'
  return out
}

/** Only for a draft that `claimErrors` found nothing wrong with. */
export const claimOf = (claim: ClaimDraft): CopyrightClaim => ({
  signature: claim.signature.trim(),
  work: claim.work.trim(),
  name: claim.name.trim(),
  address: claim.address.trim(),
  phone: claim.phone.trim(),
  email: claim.email.trim(),
  goodFaith: true,
  accurate: true,
})

export function CopyrightFields({ claim, onChange, errors }: { claim: ClaimDraft; onChange: (claim: ClaimDraft) => void; errors: Partial<Record<ClaimField, string>> }) {
  const id = useId()
  const set = <K extends ClaimField>(field: K) => (value: ClaimDraft[K]) => onChange({ ...claim, [field]: value })
  const text = (field: Exclude<ClaimField, 'work' | 'goodFaith' | 'accurate'>, label: string, maxLength: number, hint?: string) => (
    <div data-field={field}>
      <TextField label={label} value={claim[field]} onChange={set(field)} maxLength={maxLength} error={errors[field]} hint={hint} />
    </div>
  )
  return (
    <>
      <p className="s-callout">A copyright report is a legal notice, so it needs all of this. The person who reviews reports sees it.</p>
      <div className="r-field" data-field="work">
        <label className="r-field__label" htmlFor={`${id}work`}>
          Which work of yours is it?
        </label>
        <textarea
          id={`${id}work`}
          className="r-field__control"
          rows={3}
          maxLength={2000}
          value={claim.work}
          onChange={(e) => set('work')(e.target.value)}
          aria-invalid={Boolean(errors.work) || undefined}
          data-invalid={errors.work ? '' : undefined}
          aria-describedby={errors.work ? `${id}hint ${id}error` : `${id}hint`}
        />
        <p id={`${id}hint`} className="r-field__hint">
          Name it, and say where the original can be seen if it is online.
        </p>
        {errors.work && (
          <p id={`${id}error`} className="r-field__error">
            <span aria-hidden>!</span>
            {errors.work}
          </p>
        )}
      </div>
      {text('name', 'Your name', 200)}
      {text('address', 'Postal address', 500)}
      {text('phone', 'Phone number', 40)}
      {text('email', 'Email address', 200)}
      <div data-field="goodFaith">
        <TickBox checked={claim.goodFaith} onChange={set('goodFaith')} error={errors.goodFaith}>
          I believe in good faith that this use is not allowed by the copyright owner, their agent or the law.
        </TickBox>
      </div>
      <div data-field="accurate">
        <TickBox checked={claim.accurate} onChange={set('accurate')} error={errors.accurate}>
          The information here is accurate and, under penalty of perjury, I am the owner of this work or allowed to act for the owner.
        </TickBox>
      </div>
      {text('signature', 'Signature', 100, 'Type your full name. It counts as your signature.')}
    </>
  )
}
