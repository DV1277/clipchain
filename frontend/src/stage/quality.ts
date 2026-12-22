import { isCalm } from '@/ui/calm'

/**
 * full: everything. lite: no glow pass and lower resolution, for weak devices.
 * still: one picture per scroll position, no animation (reduced motion, data saver).
 * none: no WebGL at all, so the page shows its flat fallback.
 */
export type Tier = 'full' | 'lite' | 'still' | 'none'

export function pickTier(): Tier {
  const probe = document.createElement('canvas').getContext('webgl2')
  if (!probe) return 'none'
  probe.getExtension('WEBGL_lose_context')?.loseContext()
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number }
  if (isCalm() || nav.connection?.saveData) return 'still'
  const memory = nav.deviceMemory ?? 8
  const cores = navigator.hardwareConcurrency ?? 8
  return memory < 4 || cores < 4 ? 'lite' : 'full'
}

/**
 * Lowers sharpness a step when frames run slow and raises it when they
 * recover. If it bottoms out and stays slow, it asks to drop the glow pass.
 * It never stops the animation: a throttled or busy tab is not a weak device,
 * and only the visitor's own settings choose still pictures.
 */
export function createGovernor(start: number, onChange: (res: number) => void, onSlow: () => void) {
  let res = start
  let fps = 60
  let since = performance.now()
  let slowSince = 0
  const MIN = 0.75
  return {
    get res() {
      return res
    },
    get fps() {
      return fps
    },
    frame(now: number, dt: number) {
      fps += (1 / Math.max(0.001, dt) - fps) * 0.05
      if (now - since < 1600) return
      since = now
      let next = res
      if (fps < 40 && res > MIN) next = Math.max(MIN, res - 0.15)
      else if (fps > 57 && res < start) next = Math.min(start, res + 0.1)
      if (next !== res) {
        res = next
        onChange(res)
      }
      if (fps < 30 && res <= MIN) {
        slowSince ||= now
        if (now - slowSince > 6000) onSlow()
      } else slowSince = 0
    },
  }
}
