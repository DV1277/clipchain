'use client'
import { ReactNode, useId } from 'react'
import { Checkbox } from '@base-ui/react/checkbox'
import { Check, WarningCircle } from '@phosphor-icons/react'

/** A tick box whose whole row is tappable. `error` shakes it once and says why. */
export function TickBox({ checked, onChange, children, error }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; error?: string | null }) {
  const id = useId()
  return (
    <div>
      <label className="r-tick" htmlFor={id} data-error={error ? '' : undefined} key={error ? 'error' : 'ok'}>
        <Checkbox.Root id={id} nativeButton render={<button type="button" />} className="r-tick__box" checked={checked} onCheckedChange={onChange} aria-describedby={error ? `${id}-error` : undefined}>
          <Checkbox.Indicator className="r-tick__mark">
            <Check size={16} weight="bold" aria-hidden />
          </Checkbox.Indicator>
        </Checkbox.Root>
        <span>{children}</span>
      </label>
      {error && (
        <p id={`${id}-error`} role="alert" className="r-field__error" style={{ marginTop: 8 }}>
          <WarningCircle size={18} weight="bold" aria-hidden />
          {error}
        </p>
      )}
    </div>
  )
}
