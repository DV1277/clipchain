'use client'
// Matrix rain over the clip while the machine searches. A small 2D canvas at 16
// frames a second, so it costs next to nothing. The characters are the file's
// own hash once it is known.
import { useEffect, useRef } from 'react'
import { isCalm, useCalm } from '@/ui/calm'

const CELL = 14

export function Rain({ sha256 }: { sha256: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const calm = useCalm()

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const glyphs = sha256 ?? '0123456789abcdef'
    let drops: number[] = []
    let k = 0
    const size = () => {
      canvas.width = canvas.clientWidth
      canvas.height = canvas.clientHeight
      ctx.font = `600 ${CELL}px ${getComputedStyle(canvas).fontFamily}`
      drops = Array.from({ length: Math.ceil(canvas.width / CELL) }, () => (Math.random() * (canvas.height / CELL)) | 0)
    }
    const step = () => {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = 'rgb(0 0 0 / 0.13)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.globalCompositeOperation = 'source-over'
      drops.forEach((y, i) => {
        ctx.fillStyle = Math.random() > 0.93 ? '#e9fff4' : '#14f195'
        ctx.fillText(glyphs[(k++ * 7 + i) % glyphs.length], i * CELL, y * CELL)
        drops[i] = y * CELL > canvas.height && Math.random() > 0.94 ? 0 : y + 1
      })
    }
    const fill = () => {
      size()
      for (let i = 0; i < 40; i++) step()
    }
    fill()
    const observer = new ResizeObserver(() => {
      if (canvas.clientWidth !== canvas.width || canvas.clientHeight !== canvas.height) fill()
    })
    observer.observe(canvas)
    const timer = isCalm() ? undefined : setInterval(step, 62)
    return () => {
      observer.disconnect()
      clearInterval(timer)
    }
  }, [sha256, calm])

  return <canvas ref={ref} className="rain" aria-hidden />
}
