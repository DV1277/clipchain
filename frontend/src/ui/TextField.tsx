'use client'
import { Field } from '@base-ui/react/field'
import { WarningCircle } from '@phosphor-icons/react'

/** Label above, hint and error below. Never a placeholder as the label. */
export function TextField({
  label,
  value,
  onChange,
  hint,
  error,
  placeholder,
  maxLength = 120,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: string
  error?: string | null
  placeholder?: string
  maxLength?: number
}) {
  return (
    <Field.Root className="r-field" invalid={Boolean(error)}>
      <Field.Label className="r-field__label">{label}</Field.Label>
      <Field.Control className="r-field__control" value={value} maxLength={maxLength} placeholder={placeholder} onValueChange={(v) => onChange(String(v))} />
      {hint && <Field.Description className="r-field__hint">{hint}</Field.Description>}
      {error && (
        <Field.Error className="r-field__error" match>
          <WarningCircle size={18} weight="bold" aria-hidden />
          {error}
        </Field.Error>
      )}
    </Field.Root>
  )
}
