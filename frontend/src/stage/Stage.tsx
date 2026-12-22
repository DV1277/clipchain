'use client'
import { ReactNode, useEffect, useRef, useState } from 'react'
import { useCalm } from '@/ui/calm'
import type { Block } from './examples'
import { pickTier, type Tier } from './quality'
import type { World } from './world'

export interface StageStats {
  fps: number
  res: number
  tier: string
}

interface Props {
  title: { wide: string[]; narrow: string[] }
  heroId?: string
  chainId?: string
  endId?: string
  blocks?: Block[]
  onBlock?: (index: number) => void
  onStats?: (stats: StageStats) => void
  onReady?: (world: World | null) => void
  /** Shown when the device has no WebGL. */
  fallback?: ReactNode
}

const fontsReady = (faces: string[]) =>
  Promise.all(
    faces.map((variable) => {
      const family = getComputedStyle(document.documentElement).getPropertyValue(variable).trim()
      return family ? document.fonts.load(`400 100px ${family}`, 'PROOF OF RARE 0123') : null
    }),
  ).catch(() => null)

/**
 * The fixed 3D canvas behind a page. It loads after the page is usable, picks a
 * quality level for the device, and starts again when reduced motion changes.
 */
export function Stage({ title, heroId, chainId, endId, blocks = [], onBlock, onStats, onReady, fallback }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const calm = useCalm()
  const [tier, setTier] = useState<Tier | null>(null)
  const callbacks = useRef({ onBlock, onStats, onReady })
  callbacks.current = { onBlock, onStats, onReady }

  useEffect(() => {
    let world: World | null = null
    let cancelled = false
    const picked: Tier = pickTier()
    setTier(picked)
    if (picked === 'none' || !canvasRef.current) return
    const begin = async () => {
      const [{ createWorld }] = await Promise.all([import('./world'), fontsReady(['--font-stalinist-one', '--font-kode-mono'])])
      if (cancelled || !canvasRef.current) return
      world = createWorld(canvasRef.current, {
        tier: picked,
        title,
        hero: heroId ? document.getElementById(heroId) : null,
        chain: chainId ? document.getElementById(chainId) : null,
        end: endId ? document.getElementById(endId) : null,
        blocks,
        onBlock: (i) => callbacks.current.onBlock?.(i),
        onStats: (s) => callbacks.current.onStats?.(s),
      })
      world.start()
      callbacks.current.onReady?.(world)
    }
    // After the first paint, so text and buttons are usable before the 3D loads.
    const hasIdle = typeof window.requestIdleCallback === 'function'
    const idle = hasIdle ? window.requestIdleCallback(begin, { timeout: 400 }) : window.setTimeout(begin, 120)
    return () => {
      cancelled = true
      if (hasIdle) window.cancelIdleCallback(idle)
      else window.clearTimeout(idle)
      world?.dispose()
      callbacks.current.onReady?.(null)
    }
    // The title and anchors are fixed for a page; reduced motion restarts the stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calm])

  return (
    <>
      <canvas ref={canvasRef} className="r-stage" aria-hidden data-tier={tier ?? undefined} />
      {tier === 'none' && fallback}
    </>
  )
}
