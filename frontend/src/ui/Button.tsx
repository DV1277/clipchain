'use client'
import Link from 'next/link'
import { MouseEvent, ReactNode } from 'react'
import { useScramble } from './Scramble'

export type ButtonVariant = 'main' | 'uv' | 'second' | 'quiet' | 'danger'

interface Common {
  children: string
  variant?: ButtonVariant
  small?: boolean
  wide?: boolean
  /** Shown instead of the label while waiting. The button keeps its size and stops responding. */
  busy?: string | null
  /** Why it cannot be used. Read out with the button, and the button stops responding. */
  disabledReason?: string | null
  icon?: ReactNode
  className?: string
}

type Props = Common & ({ href: string; onClick?: never; type?: never } | { href?: never; onClick?: (e: MouseEvent) => void; type?: 'button' | 'submit' })

const classes = ({ variant = 'main', small, wide, className }: Common) =>
  ['r-btn', `r-btn--${variant}`, small && 'r-btn--small', wide && 'r-btn--wide', className].filter(Boolean).join(' ')

/** The one button. Cut corners, liquid fill on hover, label decodes on hover. */
export function Button(props: Props) {
  const { children, busy, disabledReason, icon } = props
  const label = busy || children
  const { shown, run } = useScramble(label, 380)
  const off = Boolean(busy || disabledReason)
  const face = (
    <span className="r-btn__face">
      {icon}
      <span aria-hidden>{shown}</span>
      <span className="r-vh">{label}</span>
    </span>
  )
  const hover = () => !off && run()

  if ('href' in props && props.href) {
    return (
      <Link href={props.href} className={classes(props)} onPointerEnter={hover}>
        {face}
      </Link>
    )
  }
  return (
    <button
      type={props.type ?? 'button'}
      className={classes(props)}
      aria-disabled={off || undefined}
      aria-busy={Boolean(busy) || undefined}
      aria-description={disabledReason || undefined}
      onPointerEnter={hover}
      onClick={(e) => {
        if (off) return e.preventDefault()
        props.onClick?.(e)
      }}
    >
      {face}
    </button>
  )
}
