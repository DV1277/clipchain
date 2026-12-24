// The 3D stage behind the page: matrix rain, liquid letters, a chrome chain and
// the chain of clip blocks. One canvas for all of them, driven by scroll
// position. Ported from the approved prototype (private/design/proof-of-rare.html).
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { beat } from '@/sound/beat'
import type { Block } from './examples'
import { createGovernor, type Tier } from './quality'
import { POST_FRAGMENT, RAIN_FRAGMENT, TITLE_FRAGMENT } from './shaders'

export interface WorldOptions {
  tier: Exclude<Tier, 'none'>
  title: { wide: string[]; narrow: string[] }
  /** The section the letters sit over. Defaults to the top of the page. */
  hero?: HTMLElement | null
  /** A tall section that pins and flies the camera past the blocks. */
  chain?: HTMLElement | null
  /** The closing section, where loose links orbit. */
  end?: HTMLElement | null
  blocks: Block[]
  onBlock?: (index: number) => void
  onStats?: (stats: { fps: number; res: number; tier: string }) => void
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const GAP = 5.4
const GLYPHS = [...'0123456789ABCDEFアウカキクサシスセソタチテナニハヒフホマミムメモヤヨラリワ日二Z◎#$%*+<>/=:'].slice(0, 64)

/** The family list next/font put in a CSS variable, for drawing on a canvas. */
function family(variable: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim()
  return value || fallback
}

/** A rounded-rectangle path for one chain link. */
class Stadium extends THREE.Curve<THREE.Vector3> {
  constructor() {
    super()
  }

  getPoint(t: number, out = new THREE.Vector3()) {
    const a = 0.62
    const r = 0.42
    const length = 4 * a + 2 * Math.PI * r
    let s = (t % 1) * length
    if (s < 2 * a) return out.set(r, -a + s, 0)
    s -= 2 * a
    if (s < Math.PI * r) {
      const q = s / r
      return out.set(Math.cos(q) * r, a + Math.sin(q) * r, 0)
    }
    s -= Math.PI * r
    if (s < 2 * a) return out.set(-r, a - s, 0)
    s -= 2 * a
    const q = Math.PI + s / r
    return out.set(Math.cos(q) * r, -a + Math.sin(q) * r, 0)
  }
}

/** Neon panels baked into an environment map, so chrome has something to reflect. */
function studio(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x2b3240)
  const panel = (color: string, k: number, w: number, h: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }))
    mesh.position.set(x, y, z)
    mesh.lookAt(0, 0, 0)
    scene.add(mesh)
  }
  panel('#ffffff', 2.6, 8, 0.9, 0, 7, 3)
  panel('#14F195', 3.2, 2.4, 9, -7, 0, 2)
  panel('#9945FF', 5, 2.8, 9, 7, 1, 1)
  panel('#ffffff', 1.7, 0.3, 9, -3, 2, 8)
  panel('#9945FF', 3, 8, 1.2, 0, -7, 2)
  panel('#14F195', 2, 6, 0.5, 3, -3, 8)
  panel('#ffffff', 1.2, 0.25, 8, 4, 0, 7)
  panel('#FF3D81', 3, 1, 3, 5, 5, -6)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromScene(scene, 0.012).texture
  pmrem.dispose()
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose()
      o.material.dispose()
    }
  })
  return env
}

function glyphAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 54px ${family('--font-kode-mono', 'Menlo, monospace')}`
  GLYPHS.forEach((g, i) => ctx.fillText(g, (i % 8) * 64 + 32, (i >> 3) * 64 + 34))
  const texture = new THREE.CanvasTexture(canvas)
  texture.minFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  return texture
}

/** Red channel: letters to fill. Green channel: their outline. */
function titleTexture(lines: string[], narrow: boolean) {
  const W = 2048
  const H = narrow ? 2300 : 1060
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const face = family('--font-stalinist-one', 'Impact, sans-serif')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  const fit = (text: string, width: number) => {
    ctx.font = `400 100px ${face}`
    return (100 * width) / ctx.measureText(text).width
  }
  let y = narrow ? 70 : 20
  lines.forEach((text, i) => {
    const max = narrow ? (i === lines.length - 2 ? 430 : 900) : i === lines.length - 1 ? 900 : 430
    const size = Math.min(fit(text, W * 0.95), max)
    y += size * 0.735
    ctx.font = `400 ${size}px ${face}`
    ctx.fillStyle = '#f00'
    ctx.fillText(text, W / 2, y)
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = '#0f0'
    ctx.lineWidth = narrow ? 9 : 7
    ctx.strokeText(text, W / 2, y)
    ctx.globalCompositeOperation = 'source-over'
    y += narrow ? 90 : 58
  })
  const texture = new THREE.CanvasTexture(canvas)
  texture.anisotropy = 8
  texture.minFilter = THREE.LinearMipmapLinearFilter
  return { texture, aspect: W / H }
}

export function createWorld(canvas: HTMLCanvasElement, options: WorldOptions) {
  const { blocks } = options
  let tier = options.tier
  const animated = () => tier !== 'still'

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x030305)
  scene.environment = studio(renderer)
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120)
  const disposables: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x)

  // ---- chrome ----
  const liquid = { value: 0 }
  const chrome = keep(
    new THREE.MeshPhysicalMaterial({ color: 0xdfe6ee, metalness: 1, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.35, iridescenceIOR: 1.5, envMapIntensity: 1.1 }),
  )
  chrome.onBeforeCompile = (shader) => {
    shader.uniforms.uT = liquid
    shader.vertexShader =
      'uniform float uT;\n' +
      shader.vertexShader
        .replace('#include <begin_vertex>', 'vec3 transformed=position;float lw=sin(position.y*7.+uT*2.1)*sin(position.x*9.-uT*1.6)*.022;transformed+=normal*lw;')
        .replace(
          '#include <beginnormal_vertex>',
          'vec3 objectNormal=normalize(normal+vec3(cos(position.x*9.-uT*1.6)*sin(position.y*7.+uT*2.1),cos(position.y*7.+uT*2.1)*sin(position.x*9.-uT*1.6),0.)*.13);',
        )
  }
  const linkGeometry = keep(new THREE.TubeGeometry(new Stadium(), 150, 0.175, 28, true))

  // ---- rain ----
  const rainMaterial = keep(
    new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uT: { value: 0 },
        uA: { value: keep(glyphAtlas()) },
        uR: { value: new THREE.Vector2(1, 1) },
        uM: { value: new THREE.Vector2() },
        uS: { value: 0 },
        uTun: { value: 0 },
        uDim: { value: 1 },
        uB: { value: 0 },
      },
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,1.,1.);}',
      fragmentShader: RAIN_FRAGMENT,
    }),
  )
  const rain = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), rainMaterial)
  rain.frustumCulled = false
  rain.renderOrder = -10
  scene.add(rain)

  // ---- hero: letters and chain ----
  const hero = new THREE.Group()
  scene.add(hero)
  const titleMaterial = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      uniforms: { uX: { value: null }, uL: { value: 0 }, uT: { value: 0 }, uM: { value: new THREE.Vector2() }, uG: { value: 0 }, uB: { value: 0 }, uF: { value: 1 } },
      vertexShader: 'varying vec2 v;varying vec3 w;void main(){v=uv;vec4 q=modelMatrix*vec4(position,1.);w=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
      fragmentShader: TITLE_FRAGMENT,
    }),
  )
  let title: THREE.Mesh | null = null
  let titleAspect = 1
  let narrow: boolean | null = null
  function makeTitle() {
    const n = innerWidth / innerHeight < 0.85
    if (title && n === narrow) return
    narrow = n
    const { texture, aspect } = titleTexture(n ? options.title.narrow : options.title.wide, n)
    if (title) {
      hero.remove(title)
      title.geometry.dispose()
      ;(titleMaterial.uniforms.uX.value as THREE.Texture | null)?.dispose()
    }
    titleMaterial.uniforms.uX.value = texture
    titleAspect = aspect
    title = new THREE.Mesh(new THREE.PlaneGeometry(aspect, 1), titleMaterial)
    hero.add(title)
  }
  const links = Array.from({ length: 9 }, () => {
    const mesh = new THREE.Mesh(linkGeometry, chrome)
    hero.add(mesh)
    return mesh
  })

  // ---- blocks ----
  const train = new THREE.Group()
  scene.add(train)
  const loader = new THREE.TextureLoader()
  const bar = keep(new THREE.BoxGeometry(1, 1, 1))
  const cube = keep(new THREE.BoxGeometry(2.5, 2.5, 2.5))
  const cubes = blocks.map((block, i) => {
    const group = new THREE.Group()
    const texture = keep(loader.load(block.image))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    const material = keep(new THREE.MeshPhysicalMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.16, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.08 }))
    const box = new THREE.Mesh(cube, material)
    group.add(box)
    const frameColor = new THREE.Color(block.paid ? 0x14f195 : 0x9945ff).multiplyScalar(block.paid ? 1.15 : 1.5)
    const frame = new THREE.InstancedMesh(bar, keep(new THREE.MeshBasicMaterial({ color: frameColor })), 12)
    const m = new THREE.Matrix4()
    let k = 0
    const s = 1.46
    const w = 0.055
    for (const a of [-s, s])
      for (const c of [-s, s]) {
        frame.setMatrixAt(k++, m.makeScale(2 * s + w, w, w).setPosition(0, a, c))
        frame.setMatrixAt(k++, m.makeScale(w, 2 * s + w, w).setPosition(a, 0, c))
        frame.setMatrixAt(k++, m.makeScale(w, w, 2 * s + w).setPosition(a, c, 0))
      }
    group.add(frame)
    group.position.x = i * GAP
    train.add(group)
    if (i < blocks.length - 1)
      for (const o of [-0.62, 0, 0.62]) {
        const link = new THREE.Mesh(linkGeometry, chrome)
        link.scale.setScalar(0.56)
        link.rotation.z = Math.PI / 2
        link.rotation.x = o ? 0 : Math.PI / 2
        link.position.set(i * GAP + GAP / 2 + o * 1.35, 0, 0)
        train.add(link)
      }
    return { group, box, frame, material }
  })

  // ---- post ----
  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.5, 0.92)
  bloom.enabled = tier === 'full'
  composer.addPass(bloom)
  const post = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uV: { value: 0 }, uB: { value: 0 } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: POST_FRAGMENT,
  })
  composer.addPass(post)
  composer.addPass(new OutputPass())

  // ---- size and quality ----
  const startRes = tier === 'full' ? 1.35 : 1
  const governor = createGovernor(startRes, () => size(), () => {
    if (tier !== 'full') return
    tier = 'lite'
    bloom.enabled = false
  })
  function size() {
    const w = innerWidth
    const h = innerHeight
    const dpr = Math.min(devicePixelRatio, tier === 'still' ? 1 : governor.res)
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    composer.setPixelRatio(dpr)
    composer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    rainMaterial.uniforms.uR.value.set(w, h)
    makeTitle()
    // The still tier draws only when the scroll position changes, so a resize
    // has to force the next frame or the canvas stays blank.
    lastRender = -1
  }

  // ---- input ----
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  const onPointer = (e: PointerEvent) => {
    pointer.tx = (e.clientX / innerWidth) * 2 - 1
    pointer.ty = 1 - (e.clientY / innerHeight) * 2
  }
  const top = (el: HTMLElement) => el.getBoundingClientRect().top + scrollY

  // ---- frame ----
  let raf = 0
  let prev = performance.now()
  let T = 0
  let last = scrollY
  let vel = 0
  let level = 0
  let active = -1
  let lastRender = -1
  let statsAt = 0

  function frame(now: number) {
    const moving = animated()
    const dt = clamp((now - prev) / 1000, 0, 0.05)
    prev = now
    if (moving) governor.frame(now, dt)
    T += dt
    const t = moving ? T : 1.3
    const y = scrollY
    const vh = innerHeight
    // Still: draw once per scroll position, never on a timer.
    if (!moving && y === lastRender) {
      raf = requestAnimationFrame(frame)
      return
    }
    lastRender = y
    vel = moving ? mix(vel, clamp(((y - last) / vh) * 6, -1, 1), 0.14) : 0
    last = y
    const pulse = moving ? beat(now) : 0
    pointer.x = mix(pointer.x, moving ? pointer.tx : 0, 0.06)
    pointer.y = mix(pointer.y, moving ? pointer.ty : 0, 0.06)

    const heroTop = options.hero ? top(options.hero) : 0
    const hp = clamp((y - heroTop) / vh, 0, 1.4)
    let cp = 0
    let inChain = 0
    if (options.chain) {
      const c0 = top(options.chain)
      const ch = options.chain.offsetHeight
      cp = clamp((y - c0) / (ch - vh))
      inChain = smooth(c0 - vh * 0.8, c0 - vh * 0.05, y) * (1 - smooth(c0 + ch - vh * 0.95, c0 + ch - vh * 0.2, y))
    }
    const inEnd = options.end ? smooth(top(options.end) - vh * 0.7, top(options.end) - vh * 0.1, y) : 0

    const rainU = rainMaterial.uniforms
    rainU.uT.value = t
    rainU.uS.value = (y / vh) * 0.55
    rainU.uM.value.set(pointer.x, pointer.y)
    rainU.uTun.value = inChain * 0.999
    rainU.uDim.value = mix(0.62, 0.5, inChain)
    rainU.uB.value = pulse
    liquid.value = t

    const heroOn = hp < 1.02 || inEnd > 0.01
    hero.visible = heroOn
    train.visible = inChain > 0.005 && cubes.length > 0
    const D = 9
    camera.position.set(pointer.x * 0.55, pointer.y * 0.32, D)
    camera.lookAt(0, 0, 0)

    if (heroOn && title) {
      const H = 2 * Math.tan((camera.fov * Math.PI) / 360) * D
      const W = H * camera.aspect
      const ending = inEnd > 0.01
      const target = ending ? 0 : (moving ? 1.12 * smooth(0.1, 2.6, T) : 1.12) - hp * 1.25
      level = moving ? mix(level, target, 0.07) : target
      title.visible = !ending
      const width = Math.min(W * 0.965, H * (narrow ? 0.62 : 0.78) * titleAspect)
      title.scale.setScalar(width / titleAspect)
      title.position.set(0, (narrow ? H * 0.1 : H * 0.055) + hp * H * 1.06, -hp * 1.2)
      title.rotation.set(-pointer.y * 0.07 - hp * 0.7, pointer.x * 0.12, 0)
      const u = titleMaterial.uniforms
      u.uL.value = level
      u.uT.value = t
      u.uM.value.set(pointer.x, pointer.y)
      u.uB.value = pulse
      // The beat does not tear the letters: that added to the flash count.
      u.uG.value = moving ? clamp(Math.abs(vel) * 2 + (Math.sin(t * 0.9) > 0.975 ? 1 : 0)) : 0

      const flow = t * 0.16 + (y / vh) * 1.1
      const n = links.length
      const scale = (narrow ? 0.62 : 1) * Math.min(1, W / 9 + 0.25)
      links.forEach((link, i) => {
        if (ending) {
          const q = (i / n) * 6.283 + t * 0.35
          const r = (2.9 + Math.sin(t + i) * 0.25) * scale * 1.15
          link.position.set(Math.cos(q) * r * 1.28, Math.sin(q) * r * 0.78, Math.sin(q * 2 + t) * 1.2 - 0.6)
          link.rotation.set(t * 0.5 + i, t * 0.4 + i * 2, q)
        } else {
          const k = (((i + flow) % n) / n) * 2 - 1
          const a = Math.sin(k * 4.7 + 0.9)
          link.position.set(k * W * 0.64, -k * H * 0.4 + a * 0.35 + hp * (i % 2 ? 3 : -2.2), a * 1.45 + hp * 2)
          link.rotation.set(0, 0, Math.atan2(-H * 0.4, W * 0.64) - Math.PI / 2)
          link.rotateY(i % 2 ? Math.PI / 2 + 0.35 + pointer.x * 0.4 : 0.35 + pointer.x * 0.4)
          link.rotateX(Math.sin(t * 0.7 + i) * 0.12)
        }
        link.scale.setScalar(scale * (ending ? 0.92 : 1) * (1 + pulse * 0.05))
      })
    }

    if (train.visible) {
      const f = cp * (cubes.length - 1)
      const nw = camera.aspect < 0.85
      train.position.set(-f * GAP, 0.1 + (1 - inChain) * -3, 0)
      camera.position.set(pointer.x * 1.1 + Math.sin(t * 0.3) * 0.2, 0.9 + pointer.y * 0.6, nw ? 14.6 : mix(11.5, 8.6, inChain))
      camera.lookAt(nw ? 0 : -1.6, nw ? 0.3 : 0.05, 0)
      cubes.forEach(({ group, box, frame: bars, material }, i) => {
        const d = i - f
        const k = Math.max(0, 1 - Math.abs(d) * 1.3)
        group.rotation.set(Math.sin(t * 0.5 + i) * 0.07 + (1 - k) * 0.35, -0.42 + d * 0.95 + Math.sin(t * 0.4 + i) * 0.12 + pointer.x * 0.16, (1 - k) * d * 0.12)
        bars.scale.setScalar(1 + k * 0.12 + pulse * 0.07)
        bars.rotation.y = k * Math.sin(t * 0.6) * 0.1
        group.position.y = Math.sin(t * 0.8 + i * 1.7) * 0.12
        material.emissiveIntensity = 0.22 + k * 0.5
        void box
      })
      const nearest = Math.round(f)
      if (nearest !== active) {
        active = nearest
        options.onBlock?.(nearest)
      }
    }

    const p = post.uniforms
    p.uT.value = t % 97
    p.uV.value = vel
    p.uB.value = pulse
    bloom.strength = 0.26 + pulse * 0.4 + inChain * 0.14
    composer.render()

    if (options.onStats && now - statsAt > 500) {
      statsAt = now
      options.onStats({ fps: Math.round(governor.fps), res: governor.res, tier })
    }
    raf = requestAnimationFrame(frame)
  }

  return {
    start() {
      size()
      addEventListener('resize', size)
      addEventListener('pointermove', onPointer, { passive: true })
      prev = performance.now()
      raf = requestAnimationFrame(frame)
    },
    /** Frame cost in ms, measured by rendering n frames back to back. For the lab. */
    bench(n = 30) {
      cancelAnimationFrame(raf)
      const gl = renderer.getContext()
      const px = new Uint8Array(4)
      const t0 = performance.now()
      for (let i = 0; i < n; i++) {
        lastRender = -1
        frame(performance.now())
        cancelAnimationFrame(raf)
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
      }
      const ms = (performance.now() - t0) / n
      raf = requestAnimationFrame(frame)
      return Math.round(ms * 10) / 10
    },
    dispose() {
      cancelAnimationFrame(raf)
      removeEventListener('resize', size)
      removeEventListener('pointermove', onPointer)
      title?.geometry.dispose()
      ;(titleMaterial.uniforms.uX.value as THREE.Texture | null)?.dispose()
      disposables.forEach((d) => d.dispose())
      scene.environment?.dispose()
      composer.dispose()
      renderer.dispose()
    },
  }
}

export type World = ReturnType<typeof createWorld>
