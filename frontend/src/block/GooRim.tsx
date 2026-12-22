'use client'
// The goo around a clip, drawn with the goo box's shader. `level` is how far it
// has crept in: it thickens as each stage finishes. The picture underneath is
// ordinary page content, so nothing depends on WebGL.
import { ReactNode, useEffect, useRef, useState } from 'react'
import { GOO_FRAGMENT, GOO_VERTEX } from '@/goo/shader'
import { isCalm, useCalm } from '@/ui/calm'

/** CSS pixels drawn outside the picture, for the outer edge and the drips. */
const BLEED = 90
const UNIFORMS = ['uR', 'uB', 'uBh', 'uC', 'uCh', 'uM', 'uT', 'uP', 'uE', 'uK', 'uW', 'uGrip'] as const
/** How far the last rim got, so the next screen's goo carries on from there. */
let carried = 0

export function GooRim({ level, children }: { level: number; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const target = useRef(level)
  target.current = level
  const redraw = useRef<() => void>(undefined)
  const [flat, setFlat] = useState(false)
  const calm = useCalm()

  useEffect(() => {
    redraw.current?.()
  }, [level])

  useEffect(() => {
    const box = host.current!
    // Made here and removed on the way out, so a remount gets a fresh context.
    const canvas = document.createElement('canvas')
    canvas.className = 'goorim__canvas'
    canvas.setAttribute('aria-hidden', 'true')
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
    if (!gl) return setFlat(true)
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      return shader
    }
    const program = gl.createProgram()!
    gl.attachShader(program, compile(gl.VERTEX_SHADER, GOO_VERTEX))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, GOO_FRAGMENT))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return setFlat(true)
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const at = gl.getAttribLocation(program, 'a')
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
    const u = Object.fromEntries(UNIFORMS.map((k) => [k, gl.getUniformLocation(program, k)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>
    box.appendChild(canvas)

    let shown = carried || target.current
    let wobble = 0
    let frame = 0
    let last = 0
    const draw = (now: number) => {
      const still = isCalm()
      if (Math.abs(target.current - shown) > 0.02 && wobble < 0.2) wobble = 1
      shown = still ? target.current : shown + (target.current - shown) * 0.06
      wobble *= 0.93
      // The shader works in canvas pixels. Drawing with more of them than CSS
      // pixels makes the liquid finer, which a small screen needs.
      const scale = box.clientWidth < 520 ? 1.6 : 1.25
      const cssWidth = box.clientWidth + BLEED * 2
      const cssHeight = box.clientHeight + BLEED * 2
      const width = Math.round(cssWidth * scale)
      const height = Math.round(cssHeight * scale)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      gl.viewport(0, 0, width, height)
      // The ring is `thick` to each side of its box; place it so only the inner
      // part, growing with the level, reaches over the picture.
      const picture = box.firstElementChild as HTMLElement
      const w = picture.offsetWidth
      const h = picture.offsetHeight
      const thick = 27 + 178 * shown
      const reach = 4 + 100 * shown
      const shrink = 1 - shown * 0.16
      gl.uniform2f(u.uR, width, height)
      gl.uniform2f(u.uB, (BLEED + picture.offsetLeft + w / 2) * scale, height - (BLEED + picture.offsetTop + h / 2) * scale)
      gl.uniform2f(u.uBh, ((w / 2 - reach) * scale + thick) / shrink, ((h / 2 - reach) * scale + thick) / shrink)
      gl.uniform2f(u.uC, 0, 0)
      gl.uniform2f(u.uCh, 0, 0)
      gl.uniform2f(u.uM, -999, -999)
      gl.uniform1f(u.uT, still ? 1.3 : now / 1000)
      gl.uniform1f(u.uP, 0)
      gl.uniform1f(u.uE, shown)
      gl.uniform1f(u.uK, still ? 0 : wobble)
      gl.uniform1f(u.uW, 0)
      gl.uniform1f(u.uGrip, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      // 30 frames a second is plenty for slow liquid, and kinder to the battery.
      if (now - last < 32) return
      last = now
      draw(now)
    }
    redraw.current = () => {
      if (isCalm()) draw(0)
    }
    if (isCalm()) draw(0)
    else frame = requestAnimationFrame(loop)
    const resize = new ResizeObserver(() => redraw.current?.())
    resize.observe(box)

    return () => {
      cancelAnimationFrame(frame)
      carried = shown
      resize.disconnect()
      redraw.current = undefined
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
    }
  }, [calm])

  return (
    <div ref={host} className="goorim" data-flat={flat || undefined}>
      {children}
    </div>
  )
}
