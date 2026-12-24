'use client'
// The goo box: black liquid that reaches for a clip as it is dragged closer,
// grabs it, swallows it and opens on the score. It also takes a tap, a key
// press or a real file. Ported from the approved prototype.
import { DragEvent, Fragment, useEffect, useRef, useState } from 'react'
import '@/ui/rare.css'
import { Button } from '@/ui/Button'
import { isCalm } from '@/ui/calm'
import { useScramble } from '@/ui/Scramble'
import { beat } from '@/sound/beat'
import type { ExampleClip } from '@/stage/examples'
import { GOO_FRAGMENT, GOO_VERTEX } from './shader'

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const UNIFORMS = ['uR', 'uB', 'uBh', 'uC', 'uCh', 'uM', 'uT', 'uP', 'uE', 'uK', 'uW', 'uGrip'] as const
type Uniforms = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>

interface Card {
  x: number
  y: number
  vx: number
  vy: number
  s: number
  gone: boolean
  home: { x: number; y: number; w: number; h: number } | null
}

function setup(canvas: HTMLCanvasElement): { gl: WebGL2RenderingContext; u: Uniforms } | null {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
  if (!gl) return null
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'goo shader failed')
    return s
  }
  const program = gl.createProgram()!
  gl.attachShader(program, compile(gl.VERTEX_SHADER, GOO_VERTEX))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, GOO_FRAGMENT))
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(program, 'a')
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  const u = Object.fromEntries(UNIFORMS.map((k) => [k, gl.getUniformLocation(program, k)])) as Uniforms
  return { gl, u }
}

type Phase = 'idle' | 'eat' | 'done'

interface Props {
  clips: ExampleClip[]
  /** Where clips start, as percentages of the box. One per clip. */
  spots?: { left?: string; right?: string; top: string }[]
  /** Called with a real video file dropped onto the box or chosen. */
  onFile?: (file: File) => void
  /** The lines shown while chewing. */
  stages?: string[]
  heading?: React.ReactNode
}

const DEFAULT_SPOTS = [
  { left: '5%', top: '40%' },
  { right: '6%', top: '34%' },
  { left: '12%', top: '75%' },
]

export function GooBox({ clips, spots = DEFAULT_SPOTS, onFile, stages = ['Reading frames', 'Hunting for copies', 'Weighing the odds'], heading }: Props) {
  const sectionRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mouthRef = useRef<HTMLDivElement>(null)
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([])
  const cards = useRef<Card[]>(clips.map(() => ({ x: 0, y: 0, vx: 0, vy: 0, s: 1, gone: false, home: null })))
  const motion = useRef({ held: -1, prey: -1, pull: 0, eat: 0, eatTarget: 0, wobble: 0, near: 0, pointer: { x: -999, y: -999 }, grab: { x: 0, y: 0 }, moved: 0, last: { x: 0, y: 0, w: 10, h: 10 } })
  const [phase, setPhase] = useState<Phase>('idle')
  const [result, setResult] = useState<ExampleClip | null>(null)
  const [scanText, setScanText] = useState('')
  const [dropping, setDropping] = useState(false)
  const scan = useScramble(scanText, 300)
  const phaseRef = useRef<Phase>('idle')
  phaseRef.current = phase
  const [noGl, setNoGl] = useState(false)

  const box = () => {
    const r = sectionRef.current!.getBoundingClientRect()
    const q = mouthRef.current!.getBoundingClientRect()
    return { cx: q.left - r.left + q.width / 2, cy: q.top - r.top + q.height / 2, w: q.width / 2, h: q.height / 2, fw: r.width, fh: r.height }
  }
  const homeOf = (i: number) => {
    const el = cardRefs.current[i]!
    const c = cards.current[i]
    const r = sectionRef.current!.getBoundingClientRect()
    const q = el.getBoundingClientRect()
    return { x: q.left - r.left + q.width / 2 - c.x, y: q.top - r.top + (q.width * 0.625) / 2 - c.y, w: q.width / 2 / c.s, h: (q.width * 0.3125) / c.s }
  }

  async function swallow(i: number) {
    if (phaseRef.current !== 'idle') return
    const m = motion.current
    cards.current[i].home ??= homeOf(i)
    m.prey = i
    m.held = -1
    phaseRef.current = 'eat'
    setPhase('eat')
    await wait(isCalm() ? 0 : 760)
    m.eatTarget = 1
    m.wobble = 1
    cards.current[i].gone = true
    for (const line of stages) {
      setScanText(line.toUpperCase())
      m.wobble = 0.8
      await wait(isCalm() ? 500 : 720)
    }
    setScanText('')
    m.eatTarget = 0
    m.wobble = 1.6
    setResult(clips[i])
    setPhase('done')
  }

  function reset() {
    const m = motion.current
    if (m.prey >= 0) Object.assign(cards.current[m.prey], { gone: false, x: 0, y: 0, s: 1 })
    m.prey = -1
    m.wobble = 1
    setResult(null)
    setPhase('idle')
  }

  useEffect(() => {
    if (scanText) scan.run(scanText, 300)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanText])

  // The drawing loop. Runs only while the box is on screen.
  useEffect(() => {
    const canvas = canvasRef.current!
    const section = sectionRef.current!
    let ctx: ReturnType<typeof setup> = null
    try {
      ctx = setup(canvas)
    } catch {
      ctx = null
    }
    if (!ctx) {
      setNoGl(true)
      return
    }
    const { gl, u } = ctx
    let raf = 0
    let visible = false
    let T = 0
    let prev = performance.now()
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible && !raf) raf = requestAnimationFrame(draw)
    })
    seen.observe(section)

    function draw(now: number) {
      raf = 0
      // A frame already queued can still arrive after the box has unmounted.
      if (!visible || !sectionRef.current || !mouthRef.current) return
      const dt = clamp((now - prev) / 1000, 0, 0.05)
      prev = now
      const calm = isCalm()
      T += dt
      const t = calm ? 1.3 : T
      const m = motion.current
      const b = box()
      const eating = phaseRef.current === 'eat'
      cards.current.forEach((c, i) => {
        const el = cardRefs.current[i]
        if (!el) return
        if (i === m.prey && eating && !c.gone && c.home) {
          c.x = mix(c.x, b.cx - c.home.x, 0.11)
          c.y = mix(c.y, b.cy - c.home.y, 0.11)
          c.s = mix(c.s, 0.62, 0.06)
        } else if (m.held !== i && !c.gone) {
          c.vx = (c.vx - c.x * 0.09) * 0.8
          c.vy = (c.vy - c.y * 0.09) * 0.8
          c.x += c.vx
          c.y += c.vy
        }
        const bob = m.held === i || calm ? 0 : Math.sin(t * 1.1 + i * 2) * 7
        el.style.transform = `translate(${c.x}px,${c.y + bob}px) scale(${c.s}) rotate(${clamp(c.x * 0.012, -7, 7)}deg)`
        el.style.visibility = c.gone ? 'hidden' : ''
      })
      const target = m.held >= 0 ? m.held : eating && m.prey >= 0 && !cards.current[m.prey].gone ? m.prey : -1
      let pull = 0
      if (target >= 0) {
        const c = cards.current[target]
        const h = c.home ?? homeOf(target)
        const C = { x: h.x + c.x, y: h.y + c.y, w: h.w * c.s, h: h.h * c.s }
        const d = Math.hypot(Math.max(0, Math.abs(C.x - b.cx) - b.w - C.w * 0.6), Math.max(0, Math.abs(C.y - b.cy) - b.h - C.h * 0.6))
        pull = eating ? 1 : 1 - smooth(60, Math.min(560, b.fw * 0.4), d)
        m.last = C
      }
      m.pull = mix(m.pull, pull, pull > m.pull ? 0.1 : 0.07)
      m.eat = mix(m.eat, m.eatTarget, m.eatTarget ? 0.12 : 0.09)
      m.wobble *= 0.93
      const near =
        target < 0 && phaseRef.current === 'idle'
          ? 1 - smooth(40, 260, Math.hypot(Math.max(0, Math.abs(m.pointer.x - b.cx) - b.w), Math.max(0, Math.abs(m.pointer.y - b.cy) - b.h)))
          : 0
      m.near = mix(m.near, near, 0.08)

      const dp = Math.min(devicePixelRatio, innerWidth > 1200 ? 0.9 : 1.1)
      const W = Math.round(b.fw * dp)
      const H = Math.round(b.fh * dp)
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W
        canvas.height = H
      }
      gl.viewport(0, 0, W, H)
      const Y = (v: number) => (b.fh - v) * dp
      const q = m.last
      gl.uniform2f(u.uR, W, H)
      gl.uniform2f(u.uB, b.cx * dp, Y(b.cy))
      gl.uniform2f(u.uBh, b.w * dp, b.h * dp)
      gl.uniform2f(u.uC, q.x * dp, Y(q.y))
      gl.uniform2f(u.uCh, q.w * dp, q.h * dp)
      gl.uniform2f(u.uM, m.pointer.x * dp, Y(m.pointer.y))
      gl.uniform1f(u.uT, t)
      gl.uniform1f(u.uP, m.pull)
      gl.uniform1f(u.uE, m.eat)
      gl.uniform1f(u.uK, m.wobble + (calm ? 0 : beat(now) * 0.5))
      gl.uniform1f(u.uW, calm ? 0 : m.near)
      gl.uniform1f(u.uGrip, smooth(0.72, 1, m.pull))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      raf = requestAnimationFrame(draw)
    }
    return () => {
      seen.disconnect()
      cancelAnimationFrame(raf)
      // React's development double-mount reuses this canvas, so only free the
      // context once the canvas has really left the page.
      setTimeout(() => {
        if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext()
      }, 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDropping(false)
    const file = e.dataTransfer.files[0]
    if (file && onFile) onFile(file)
  }

  return (
    <section
      ref={sectionRef}
      className="r-goo"
      data-phase={phase}
      data-dropping={dropping || undefined}
      onPointerMove={(e) => {
        const r = sectionRef.current!.getBoundingClientRect()
        motion.current.pointer = { x: e.clientX - r.left, y: e.clientY - r.top }
      }}
      onDragOver={(e) => {
        if (!onFile) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      {heading}
      {clips.map((clip, i) => (
        <button
          key={clip.name}
          ref={(el) => {
            cardRefs.current[i] = el
          }}
          type="button"
          className="r-goo__clip"
          style={spots[i] ?? DEFAULT_SPOTS[i % 3]}
          disabled={phase !== 'idle'}
          aria-label={`Feed ${clip.name} to the machine`}
          onPointerDown={(e) => {
            if (phaseRef.current !== 'idle' || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            const m = motion.current
            const c = cards.current[i]
            c.home = homeOf(i)
            m.held = i
            m.moved = 0
            m.grab = { x: e.clientX - c.x, y: e.clientY - c.y }
          }}
          onPointerMove={(e) => {
            const m = motion.current
            if (m.held !== i) return
            const c = cards.current[i]
            const nx = e.clientX - m.grab.x
            const ny = e.clientY - m.grab.y
            m.moved += Math.abs(nx - c.x) + Math.abs(ny - c.y)
            c.x = nx
            c.y = ny
          }}
          onPointerUp={() => {
            const m = motion.current
            if (m.held !== i) return
            const c = cards.current[i]
            const b = box()
            const h = c.home!
            const inside = Math.abs(h.x + c.x - b.cx) < b.w * 0.95 && Math.abs(h.y + c.y - b.cy) < b.h * 0.95
            m.held = -1
            if (m.moved < 8 || inside) swallow(i)
          }}
          onPointerCancel={() => {
            motion.current.held = -1
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              swallow(i)
            }
          }}
        >
          <img src={clip.image} alt={clip.alt} draggable={false} />
          {/* A narrow phone breaks the file name after an underscore, not inside a word. */}
          <span>
            {clip.name.split('_').map((part, n) => (
              <Fragment key={n}>
                {n > 0 && (
                  <>
                    _<wbr />
                  </>
                )}
                {part}
              </Fragment>
            ))}
          </span>
        </button>
      ))}
      <canvas ref={canvasRef} className="r-goo__canvas" aria-hidden data-off={noGl || undefined} />
      <div ref={mouthRef} className="r-goo__mouth" data-flat={noGl || undefined}>
        <div className="r-goo__idle" aria-hidden={phase !== 'idle'}>
          <b>Hungry.</b>
          MP4, MOV or WebM
          <br />
          60 seconds max
        </div>
        <div className="r-goo__scan r-data" aria-hidden>
          {scan.shown}
        </div>
        <div className="r-goo__verdict" data-on={result ? '' : undefined}>
          {result && (
            <>
              <span className="r-goo__score">{result.score.toFixed(1)}</span>
              <span className="r-goo__tier">{result.tier}</span>
              <span className="r-goo__pay r-data">{result.result}</span>
              <Button small onClick={reset}>
                Feed it again
              </Button>
            </>
          )}
        </div>
        <p className="r-vh" role="status">
          {phase === 'eat' ? `Scoring ${clips[motion.current.prey]?.name ?? 'the clip'}.` : result ? `${result.score.toFixed(1)}, ${result.tier}. ${result.result}` : ''}
        </p>
      </div>
    </section>
  )
}
