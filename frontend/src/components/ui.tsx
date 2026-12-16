'use client'
import Link from 'next/link'
import { ButtonHTMLAttributes, ReactNode, useEffect, useRef } from 'react'

const BUTTON_BASE =
  'inline-flex min-h-12 items-center justify-center gap-2.5 rounded-xl px-5 py-3 text-center font-display text-[0.8rem] font-bold uppercase tracking-[0.1em] transition disabled:cursor-not-allowed disabled:opacity-50'

export const buttonStyle = {
  primary: `${BUTTON_BASE} bg-cyan text-ink shadow-[0_0_24px_rgba(34,211,238,0.25)] hover:bg-[#5be0f3]`,
  secondary: `${BUTTON_BASE} border border-cyan/40 text-cyan hover:border-cyan hover:bg-cyan/5`,
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonStyle }) {
  return <button type="button" className={`${buttonStyle[variant]} ${className}`} {...props} />
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`flex flex-col gap-6 rounded-2xl border border-cyan/20 bg-panel p-5 shadow-[0_24px_48px_rgba(0,0,0,0.5)] sm:p-9 ${className}`}
    >
      {children}
    </section>
  )
}

export const TOTAL_STEPS = 5

/** Title of a wizard step. Takes focus when the step appears. */
export function StepHeader({ title, step, focus = true }: { title: string; step?: number; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!focus) return
    ref.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [focus, title])
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h1 ref={ref} tabIndex={-1} className="font-display text-lg font-bold uppercase tracking-[0.08em] text-white">
        {title}
      </h1>
      {step && (
        <span className="font-display text-xs uppercase tracking-[0.12em] text-cyan">
          Step {step} of {TOTAL_STEPS}
        </span>
      )}
    </div>
  )
}

export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="font-display text-sm font-bold uppercase tracking-[0.1em] text-white">
      {children}
    </h2>
  )
}

const TONES = {
  info: 'border-cyan/25 bg-cyan/5 text-soft',
  good: 'border-lime/35 bg-lime/10 text-soft',
  warn: 'border-warn/35 bg-warn/10 text-[#fde9b4]',
  error: 'border-danger/40 bg-danger/10 text-danger',
}

export function Notice({
  tone = 'info',
  title,
  children,
}: {
  tone?: keyof typeof TONES
  title?: string
  children: ReactNode
}) {
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={`rounded-xl border px-4 py-3.5 leading-relaxed ${TONES[tone]}`}>
      {title && <p className="mb-1 font-semibold text-white">{title}</p>}
      {children}
    </div>
  )
}

export function Spinner() {
  return (
    <svg className="h-5 w-5 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.3" />
      <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function Logo() {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2.5">
      <img
        src="/logo.png"
        alt=""
        width={59}
        height={32}
        className="h-7 w-auto drop-shadow-[0_0_8px_rgba(34,211,238,0.55)] sm:h-8"
      />
      <span className="font-display text-sm font-bold tracking-[0.1em] text-white sm:text-[0.95rem]">CLIPCHAIN</span>
    </Link>
  )
}

export function ExternalLink({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className || 'text-cyan underline underline-offset-4 hover:text-white'}
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
