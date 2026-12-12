import { Suspense, useEffect, useRef, useState } from 'react'
import { reportError } from '../../shell/reportError'
import { Canvas, useThree } from '@react-three/fiber'
import { fontsReady } from './canvasArt'
import World from './World'
import { LITE, RICH, TIER, QUALITY_STEPS, START_STEP, rememberLight } from './device'
import { DOORS_OPEN } from './rail'

// The 3D scene behind the page. It is a chunk of its own (three.js and the
// models), loaded after the page is already up and usable: until it is ready
// the page shows a painted sky, and the scene fades in over it (TempleJourney).
// It starts at the best its device's tier allows (device.js), measures in
// its first seconds (while the visitor is still at the gate) whether the
// device keeps up, and steps down a notch at a time if not: fewer pixels
// first, then coarser shadows, then shadows redrawn less often. It
// steps back up when there is room again. If the graphics chip takes its
// memory back, onLost: the page goes on without the scene.
export default function Stage3D({ rail, reduced, pointer, anchors, lang, paused, onReady, onLost }) {
  const [fonts, setFonts] = useState(false)
  const [step, setStep] = useState(START_STEP)
  const { ratio: dpr, shadow, every } = QUALITY_STEPS[step]
  // a phone given the full scene that cannot keep up even at its lightest
  // step starts with the light scene next time (device.js)
  const decline = () => { if (step < QUALITY_STEPS.length - 1) setStep(step + 1); else if (RICH) rememberLight() }
  const incline = () => { if (step > 0) setStep(step - 1) }
  const lost = useRef(onLost)
  lost.current = onLost
  // Taking the scene down (the visitor leaves for the phone site or the
  // administrators' pages) gives its context back on purpose, half a second
  // later: that is not a loss, and must not keep 3D off for the visit.
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { fontsReady().then(() => setFonts(true)) }, [])
  if (!fonts) return null
  return (
    <Canvas
      aria-hidden="true"
      frameloop="never"
      dpr={dpr}
      shadows={!LITE}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ fov: 50, near: 0.1, far: 1200, position: [0, 9, 60] }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', () => {
          if (!mounted.current) return
          reportError('webgl', `The 3D scene lost its graphics context (quality ${TIER}, ${dpr}x${shadow ? `, shadows ${shadow}` : ''})`)
          lost.current?.()
        }, { once: true })
      }}
      data-quality={`${TIER} ${dpr} ${shadow ? `shadows ${shadow}${every > 1 ? `/${every}` : ''}` : 'no-shadows'}`}
      onPointerMove={e => {
        pointer.x = (e.clientX / window.innerWidth) * 2 - 1
        pointer.y = -(e.clientY / window.innerHeight) * 2 + 1
      }}
    >
      <Pacer
        rail={rail} pointer={pointer} reduced={reduced} paused={paused}
        onDecline={decline} onIncline={incline}
      />
      <Suspense fallback={null}>
        <World rail={rail} reduced={reduced} pointer={pointer} shadowSize={shadow} shadowEvery={every} onReady={onReady} anchors={anchors} lang={lang} />
      </Suspense>
    </Canvas>
  )
}

// ── How often the scene is drawn ─────────────────────────────────────────
// While anything moves (the visitor scrolls or touches, the pointer moves, the
// camera is still easing in, the window changes size) it is drawn every frame.
// When the camera stands still only the few things that move by themselves
// need drawing: the petals and the sparkles in the sky at the gate (not on
// light devices, nor with reduced motion), the lamp flames and the dust in the
// hall; out in the courtyard nothing does. So it is drawn more slowly then,
// which keeps a phone cool and its battery longer, and leaves the processor to
// the page. At the end of the walk, under the workspace, it is not drawn at all.
const STILL = 2e-4  // rail the camera has left to ease: under this it stands still
const LINGER = 450  // ms drawn at full speed after the last movement
function idleGap(r, reduced) {
  if (r < 1.3) return LITE || reduced ? 250 : 33  // the gate
  if (r < DOORS_OPEN[1] + 0.05) return LITE ? 50 : 33  // the hall's flames
  return 250 // the courtyard
}

// Whether the device keeps up is measured only over frames drawn back to back
// at full speed (the slow drawing while still is chosen, not a struggle), in
// half-second windows, leaving out each window's longest frame (a one-off
// pause, as a texture is uploaded, is not slowness). Four slow windows in a
// row (under 40 frames a second) and it steps down; six quick ones (55 and
// over) and it steps up, at most twice in a visit. In the first seconds
// after the scene is up it draws at full speed to measure, and two slow
// windows are enough: the visitor is still at the gate.
const WINDOW = 500, SLOW = 40, QUICK = 55
const CALIBRATE = [1500, 6000] // ms after the scene starts

function Pacer({ rail, pointer, reduced, paused, onDecline, onIncline }) {
  const advance = useThree(s => s.advance)
  const gl = useThree(s => s.gl)
  const cb = useRef({ onDecline, onIncline })
  cb.current = { onDecline, onIncline }
  const inclines = useRef(0)
  const born = useRef(performance.now()) // once per scene, not per pause
  useEffect(() => {
    if (paused) return
    let id = 0, lastDraw = -Infinity, busyUntil = 0, px = pointer.x, py = pointer.y
    let prev = 0, sum = 0, n = 0, longest = 0, wins = []
    const calibrating = () => { const t = performance.now() - born.current; return t > CALIBRATE[0] && t < CALIBRATE[1] }
    const bump = () => { busyUntil = performance.now() + LINGER }
    const measure = dt => {
      sum += dt; n++; longest = Math.max(longest, dt)
      if (sum < WINDOW) return
      wins.push(n > 1 ? ((n - 1) * 1000) / (sum - longest) : (n * 1000) / sum)
      sum = 0; n = 0; longest = 0
      if (wins.length > 6) wins.shift()
      const need = calibrating() ? 2 : 4
      if (wins.length >= need && wins.slice(-need).every(f => f < SLOW)) {
        wins = []
        cb.current.onDecline(); bump() // (the canvas is cleared as it changes size)
      } else if (inclines.current < 2 && wins.length === 6 && wins.every(f => f >= QUICK)) {
        wins = []; inclines.current++
        cb.current.onIncline(); bump()
      }
    }
    const ctx = gl.getContext()
    const loop = now => {
      if (ctx.isContextLost()) return // the page goes on without the scene (onLost)
      id = requestAnimationFrame(loop)
      if (Math.abs(rail.target - rail.smooth) > STILL || pointer.x !== px || pointer.y !== py || calibrating()) busyUntil = now + LINGER
      px = pointer.x; py = pointer.y
      const full = now < busyUntil
      if (!full && now - lastDraw < idleGap(rail.smooth, reduced) - 4) { prev = 0; return }
      if (full && prev) measure(now - prev)
      prev = full ? now : 0
      lastDraw = now
      advance(now / 1000)
    }
    bump()
    id = requestAnimationFrame(loop)
    const events = ['resize', 'pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach(e => window.addEventListener(e, bump, { passive: true }))
    document.addEventListener('visibilitychange', bump)
    return () => {
      cancelAnimationFrame(id)
      events.forEach(e => window.removeEventListener(e, bump))
      document.removeEventListener('visibilitychange', bump)
    }
  }, [paused, reduced, advance, gl, rail, pointer])
  return null
}
