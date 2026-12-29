import { useEffect, useRef } from 'react'

const pi = Math.PI
const { sin, cos } = Math

// Each loop is a latitude on a rotating, rippling surface. The front and back
// are both drawn so that the waves intensify where the projection folds.
function render(c: CanvasRenderingContext2D, t: number, energy: number) {
  const size = c.canvas.width
  c.setTransform(size / 400, 0, 0, size / 400, size / 2, size / 2)
  c.clearRect(-200, -200, 400, 400)
  const g = c.createLinearGradient(-122, -100, 114, 120)
  g.addColorStop(0, '#875aff')
  g.addColorStop(0.22, '#cb7cff')
  g.addColorStop(0.46, '#9e39ff')
  g.addColorStop(0.72, '#6453ff')
  g.addColorStop(0.92, '#43acff')
  g.addColorStop(1, '#6b85ff')
  c.strokeStyle = g
  c.fillStyle = g
  c.globalCompositeOperation = 'lighter'
  const a = 0.39 + 0.15 * sin(t * 0.61),
    b = -0.34 + 0.19 * sin(t * 0.4)
  const scale = 140 + 2 * sin(t * 0.83) + energy * 4
  const lines = 154,
    samples = 232
  for (let row = 0; row < lines; row++) {
    const lat = pi * (row / (lines - 1) - 0.5)
    const y = sin(lat),
      r = cos(lat)
    const f = 2.1 * y + 1.45 * sin(t * 0.58)
    const ripple = 0.14 * sin(6 * y + t * 0.52)
    const glint = 1 + 0.69 * cos(16 * lat + t * 0.55)
    c.globalAlpha = 0.09 + 0.17 * glint
    c.lineWidth = 0.49 + 0.34 * glint
    c.beginPath()
    for (let i = 0; i <= samples; i++) {
      const angle = (i * 2 * pi) / samples
      const w = angle + 0.25 * t
      const x = r * cos(angle),
        z = r * sin(angle)
      const radius =
        scale *
        (1 +
          (0.045 * r * sin(3 * w + f) +
            0.041 * cos(5 * w - f + 0.3 * t) * r * r +
            0.036 * sin(8 * y - t)) *
            (1 + 0.4 * energy))
      const wave =
        y +
        r *
          r *
          (0.23 * sin(2 * w + f * 0.75) + 0.13 * sin(3 * w - 1.5 * y + t * 0.4) + ripple) *
          (0.12 + 1.29 * z * z) +
        energy * 0.035 * r * sin(7 * w + 9 * t)
      const X = (x + 0.035 * r * sin(2 * w + f)) * radius
      const Y = (wave * cos(a) - z * sin(a)) * radius
      const u = X * cos(b) - Y * sin(b),
        v = X * sin(b) + Y * cos(b)
      if (i === 0) c.moveTo(u, v)
      else c.lineTo(u, v)
      if (i % 2 === 0 && row % 2 === 0) {
        const d = 0.8 + 0.55 * glint
        c.fillRect(u - d / 2, v - d / 2, d, d)
      }
    }
    c.stroke()
  }
  c.globalAlpha = 1
  c.globalCompositeOperation = 'source-over'
}

export default function Orb({ speaking }: { speaking: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null),
    active = useRef(false)
  active.current = speaking
  useEffect(() => {
    const el = ref.current!,
      ctx = el.getContext('2d')!
    let id = 0,
      last = -100,
      energy = 0
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    function draw(ms: number) {
      if (!document.hidden && ms - last > (active.current ? 39 : 64)) {
        last = ms
        energy += ((active.current ? 0.7 + 0.3 * sin(ms * 0.014) : 0) - energy) * 0.34
        render(ctx, ms * 0.00055, energy)
      }
      if (!reduce.matches) id = requestAnimationFrame(draw)
    }
    draw(0)
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <div className={'orb' + (speaking ? ' talking' : '')} aria-hidden>
      <div className="halo" />
      <canvas ref={ref} width="860" height="860" />
    </div>
  )
}
