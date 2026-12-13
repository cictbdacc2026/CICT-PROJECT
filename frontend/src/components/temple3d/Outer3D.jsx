import { Suspense, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { Sparkles, useTexture } from '@react-three/drei'
import { useSurface, gold } from './materials'
import { makeCanvas, canvasTexture, drawKolam } from './canvasArt'
import { PLACES, span } from './path'
import { Scatter, MODEL, GOPURAM_STYLE } from './models'
import { mouldedBlock, PEDESTAL, WALL_BASE, WALL_COPING } from './mouldings'
import Gopuram3D, { GATE_HALF_WIDTH } from './Gopuram3D'
import { LIGHT_ASSETS, LITE, aniso } from './device'

/* ── Compound walls with kavi stripes ──────────────────────────────── */

// Kavi stripes painted on lime plaster: the ochre-red soaks into the plaster's
// grain (multiplied over it), with rain streaks from the coping and splash
// grime at the foot. The texture spans 4 m: four red and four white bands.
const rand0 = seed => { const x = Math.sin(seed * 91.3) * 43758.5453; return x - Math.floor(x) }
function kaviTexture(plaster) {
  // painted in 1024 units; light devices get it at half the size
  const S = 1024, c = makeCanvas(LITE ? S / 2 : S, LITE ? S / 2 : S), g = c.getContext('2d')
  if (LITE) g.scale(0.5, 0.5)
  g.drawImage(plaster, 0, 0, S, S)
  g.globalCompositeOperation = 'multiply'
  for (let i = 0; i < 4; i++) {
    const x0 = i * 256, w = 128
    g.fillStyle = '#b4372a'
    g.beginPath()
    g.moveTo(x0 + rand0(i) * 3, 0)
    for (let y = 0; y <= S; y += 32) g.lineTo(x0 + rand0(i * 31 + y) * 4, y)
    for (let y = S; y >= 0; y -= 32) g.lineTo(x0 + w + rand0(i * 17 + y) * 4, y)
    g.closePath(); g.fill()
  }
  g.globalCompositeOperation = 'source-over'
  // faded paint: lime bloom lifts the colour unevenly
  for (let k = 0; k < 140; k++) {
    g.fillStyle = `rgba(240,232,220,${0.04 + rand0(k + 900) * 0.08})`
    g.beginPath(); g.ellipse(rand0(k) * S, rand0(k + 300) * S, 20 + rand0(k + 600) * 80, 10 + rand0(k + 700) * 40, 0, 0, Math.PI * 2); g.fill()
  }
  // rain streaks below the coping
  for (let k = 0; k < 90; k++) {
    const x = rand0(k + 1200) * S, len = 80 + rand0(k + 1300) * 380
    const grad = g.createLinearGradient(0, 0, 0, len)
    grad.addColorStop(0, `rgba(60,48,38,${0.12 + rand0(k + 1400) * 0.12})`); grad.addColorStop(1, 'rgba(60,48,38,0)')
    g.fillStyle = grad; g.fillRect(x, 0, 1.5 + rand0(k + 1500) * 4, len)
  }
  // splash grime at the foot
  const foot = g.createLinearGradient(0, S, 0, S * 0.72)
  foot.addColorStop(0, 'rgba(92,66,46,0.55)'); foot.addColorStop(1, 'rgba(92,66,46,0)')
  g.fillStyle = foot; g.fillRect(0, S * 0.72, S, S * 0.28)
  return canvasTexture(c)
}

const WALL_BODY = [WALL_BASE[WALL_BASE.length - 1][0], WALL_COPING[0][0]]

export function StripedWall({ position, length, rotationY = 0 }) {
  // the same plaster as useSurface's, at its size for this device
  const s = LIGHT_ASSETS ? '_s' : ''
  const plasterMap = useTexture(`${import.meta.env.BASE_URL}textures/white_rough_plaster_diff${s}.webp`)
  const plasterNor = useTexture(`${import.meta.env.BASE_URL}textures/white_rough_plaster_nor${s}.webp`)
  const lime = useSurface('white_rough_plaster', [0.5, 0.5], { color: '#ece6db', roughness: 0.95 })
  const painted = useMemo(() => {
    const map = kaviTexture(plasterMap.image)
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.repeat.set(length / 4, 1)
    map.anisotropy = aniso(4)
    const normalMap = plasterNor.clone()
    normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping
    normalMap.repeat.set(length / 4, 1)
    normalMap.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.95 })
  }, [plasterMap, plasterNor, length])
  const base = useMemo(() => mouldedBlock(WALL_BASE, length / 2, 0.5, { cap: false }), [length])
  const coping = useMemo(() => mouldedBlock(WALL_COPING, length / 2, 0.5), [length])
  const h = WALL_BODY[1] - WALL_BODY[0]
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh geometry={base} material={lime} />
      <mesh material={painted} position={[0, WALL_BODY[0] + h / 2, 0]}><boxGeometry args={[length, h, 1]} /></mesh>
      <mesh geometry={coping} material={lime} />
    </group>
  )
}

/* ── Kolam ─────────────────────────────────────────────────────────── */

function Kolam({ rail }) {
  const canvas = useMemo(() => makeCanvas(1024, 1024), [])
  const tex = useMemo(() => { drawKolam(canvas, 0); return canvasTexture(canvas) }, [canvas])
  const state = useRef({ drawn: -1, trace: 0 })
  useFrame(() => {
    const s = state.current
    const reveal = Math.max(span(rail.smooth, 1.15, 1.58), s.trace)
    if (Math.abs(reveal - s.drawn) > 0.004) {
      drawKolam(canvas, reveal)
      tex.needsUpdate = true
      s.drawn = reveal
    }
  })
  const active = () => rail.target > 0.8 && rail.target < 2.2
  return (
    <mesh
      position={PLACES.kolam}
      userData={{ noShadow: true }}
      rotation={[-Math.PI / 2, 0, 0]}
      onPointerMove={e => { if (active()) { state.current.trace = Math.min(1, state.current.trace + 0.004); e.stopPropagation() } }}
      onClick={e => { if (active()) { state.current.trace = Math.min(1, Math.max(state.current.trace, span(rail.smooth, 1.15, 1.58)) + 0.12); e.stopPropagation() } }}
    >
      <planeGeometry args={[2.9, 2.9]} />
      <meshStandardMaterial map={tex} transparent depthWrite={false} roughness={1} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.15} />
    </mesh>
  )
}

/* ── Falling flower petals on arrival ──────────────────────────────── */

const PETAL_COUNT = 180
const PETAL_COLOURS = ['#f48fb1', '#e2456b', '#fff4f0', '#ffcc80', '#f8bbd0']
// a curled, rounded petal: an ellipse bent along its length
const petalGeo = (() => {
  const shape = new THREE.Shape()
  shape.absellipse(0, 0, 0.06, 0.1, 0, Math.PI * 2)
  const g = new THREE.ShapeGeometry(shape, 10)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setZ(i, -2.2 * p.getX(i) * p.getX(i))
  g.computeVertexNormals()
  return g
})()
// unlit so the petals keep their colour against the bright sky
const petalMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })

function Petals({ rail, reduced }) {
  const ref = useRef()
  const seeds = useMemo(() => Array.from({ length: PETAL_COUNT }, (_, i) => {
    const h = n => { const x = Math.sin(i * 91.7 + n * 47.3) * 43758.5453; return x - Math.floor(x) }
    return { x: (h(1) - 0.5) * 44, z: 4 + h(2) * 34, y0: h(3) * 34, fall: 0.6 + h(4) * 0.6, spin: 0.5 + h(5) * 1.6, ph: h(6) * 6.28, c: PETAL_COLOURS[i % PETAL_COLOURS.length] }
  }), [])
  useLayoutEffect(() => {
    const c = new THREE.Color()
    seeds.forEach((s, i) => ref.current.setColorAt(i, c.set(s.c)))
    ref.current.instanceColor.needsUpdate = true
  }, [seeds])
  const m = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const e = useMemo(() => new THREE.Euler(), [])
  const p = useMemo(() => new THREE.Vector3(), [])
  const one = useMemo(() => new THREE.Vector3(1, 1, 1), [])
  useFrame(({ clock }) => {
    const visible = !reduced && rail.smooth < 1.3
    ref.current.visible = visible
    if (!visible) return
    const t = clock.elapsedTime
    seeds.forEach((s, i) => {
      const y = 34 - ((s.y0 + t * s.fall) % 34)
      p.set(s.x + Math.sin(t * 0.7 + s.ph) * 1.2, y, s.z + Math.cos(t * 0.5 + s.ph) * 0.8)
      e.set(t * s.spin + s.ph, t * s.spin * 0.7, s.ph)
      m.compose(p, q.setFromEuler(e), one)
      ref.current.setMatrixAt(i, m)
    })
    ref.current.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[petalGeo, petalMat, PETAL_COUNT]} frustumCulled={false} userData={{ noShadow: true }} />
}

// Soft points of light drifting in the sky over the gopuram on arrival.
function SkySparkles({ rail, reduced }) {
  const ref = useRef()
  useFrame(() => { ref.current.visible = rail.smooth < 1.1 })
  return (
    <group ref={ref}>
      <Sparkles count={70} scale={[70, 34, 40]} position={[0, 24, 6]} size={4} speed={reduced ? 0 : 0.25} opacity={0.85} color="#fff4d6" noise={1.5} />
    </group>
  )
}

/* ── A small domed shrine (vimana) beside the gopuram ──────────────── */

const kalasamGeo = new THREE.LatheGeometry(
  [[0, 0], [0.32, 0.06], [0.46, 0.4], [0.28, 0.75], [0.14, 0.85], [0.22, 0.98], [0.1, 1.12], [0.07, 1.6], [0, 1.8]].map(([x, y]) => new THREE.Vector2(x, y)),
  20,
)

// Ribbed onion dome: a lathe profile drawn with few segments and flat shading
// so each segment reads as a carved rib.
const domeGeo = new THREE.LatheGeometry(
  [[3.3, 0], [3.45, 0.5], [3.4, 1.3], [3.05, 2.2], [2.4, 3.0], [1.5, 3.6], [0.6, 3.95], [0, 4.05]].map(([x, y]) => new THREE.Vector2(x, y)),
  20,
)
const chhatriGeo = new THREE.LatheGeometry(
  [[0.7, 0], [0.75, 0.25], [0.6, 0.6], [0.3, 0.85], [0, 0.95]].map(([x, y]) => new THREE.Vector2(x, y)),
  12,
)

function Vimana({ position, scale = 1 }) {
  const stone = useSurface('white_rough_plaster', [2, 1], { color: '#d6cfc2' })
  const ribbed = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d7d1c6', roughness: 0.85, flatShading: true }), [])
  return (
    <group position={position} scale={scale}>
      <mesh material={stone} position={[0, 3, 0]}><boxGeometry args={[8, 6, 8]} /></mesh>
      <mesh material={stone} position={[0, 6.2, 0]}><boxGeometry args={[8.8, 0.4, 8.8]} /></mesh>
      <mesh material={stone} position={[0, 7.4, 0]}><cylinderGeometry args={[3.1, 3.3, 2, 16]} /></mesh>
      {Array.from({ length: 12 }, (_, k) => (
        <mesh key={k} material={ribbed} position={[Math.cos((k * Math.PI) / 6) * 3.35, 7.4, Math.sin((k * Math.PI) / 6) * 3.35]}>
          <cylinderGeometry args={[0.15, 0.15, 2, 8]} />
        </mesh>
      ))}
      <mesh material={stone} position={[0, 8.5, 0]}><cylinderGeometry args={[3.6, 3.6, 0.25, 24]} /></mesh>
      <mesh geometry={domeGeo} material={ribbed} position={[0, 8.6, 0]} />
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => (
        <group key={`${sx}${sz}`} position={[sx * 3.7, 6.4, sz * 3.7]}>
          <mesh material={stone} position={[0, 0.5, 0]}><boxGeometry args={[1.1, 1, 1.1]} /></mesh>
          <mesh geometry={chhatriGeo} material={ribbed} position={[0, 1, 0]} />
        </group>
      ))}
      <mesh geometry={kalasamGeo} material={gold} position={[0, 12.55, 0]} scale={1.1} />
    </group>
  )
}

/* ── Planting ──────────────────────────────────────────────────────── */

// Deterministic pseudo-random placement so the layout is the same every visit.
const rand = seed => { const x = Math.sin(seed * 127.1) * 43758.5453; return x - Math.floor(x) }

// The hero camera stands at z = 41, eye level: palms lean into the frame from
// both edges, frangipani crowd the foot of the wall, the path is lined with
// low leafy shrubs, and a dense canopy rises behind the wall.
const PALMS = [
  { position: [-17.5, 0, 27], rotationY: 0.4, scale: 2.6 }, { position: [-23, 0, 18], rotationY: 4.4, scale: 2.4 },
  { position: [18, 0, 26], rotationY: 2.6, scale: 2.6 }, { position: [23.5, 0, 17], rotationY: 1.2, scale: 2.4 },
]
for (let i = 0; i < 20; i++) {
  const side = i % 2 ? 1 : -1
  const front = i < 8
  PALMS.push({
    position: [side * (front ? 11 + rand(i) * 20 : 10 + rand(i) * 38), 0, front ? 6 + rand(i + 40) * 9 : -6 - rand(i + 40) * 36],
    rotationY: rand(i + 9) * 6.28,
    scale: 1.9 + rand(i + 3) * 0.6,
  })
}
const FRANGIPANI = []
// big bushes in front of the compound wall, either side of the gate, from
// the foot of its plinth outwards
for (let i = 0; i < 16; i++) {
  const side = i % 2 ? 1 : -1
  FRANGIPANI.push({ position: [side * (GATE_HALF_WIDTH + 0.3 + Math.floor(i / 2) * 3.8 + rand(i + 7) * 1.5), 0, 2.6 + rand(i + 11) * 2.4], rotationY: rand(i + 13) * 6.28, scale: 1.15 + rand(i + 17) * 0.35 })
}
// along the path and in the near foreground
for (let z = 21; z <= 36; z += 3.8) {
  for (const side of [-1, 1]) {
    const k = FRANGIPANI.length
    FRANGIPANI.push({ position: [side * (6 + rand(k) * 2.2), 0, z + rand(k + 30) * 1.6], rotationY: rand(k + 60) * 6.28, scale: 1.6 + rand(k + 90) * 0.6 })
  }
}
for (const [x, z] of [[-9.5, 30], [10, 31.5], [-11.5, 24], [12, 23]]) FRANGIPANI.push({ position: [x, 0, z], rotationY: x, scale: 2.3 })
// keep the sightlines to the dome (right of the tower) and the far gopuram (left) clear
const clearOfViews = ([x, , z]) => !(x > 6 && x < 19 && z > -16) && !(x < -18 && x > -40 && z < -30)
const BACK_TREES = Array.from({ length: 18 }, (_, i) => ({
  position: [(i % 2 ? 1 : -1) * (9.5 + rand(i + 300) * 30), 0, -5 - rand(i + 310) * 22],
  rotationY: rand(i + 320) * 6.28,
  scale: 3 + rand(i + 330) * 1.2,
})).filter(t => clearOfViews(t.position))
for (let i = PALMS.length - 1; i >= 0; i--) if (!clearOfViews(PALMS[i].position)) PALMS.splice(i, 1)
// the lighter scene keeps the trees that frame the views and drops every other one behind them
const PALMS_LITE = PALMS.filter((_, i) => i < 4 || i % 2 === 0)
const FRANGIPANI_LITE = FRANGIPANI.filter((_, i) => i % 2 === 0 || i >= FRANGIPANI.length - 4)
// Guardian lions (photogrammetry of the Patan Dhoka lion, which looks along +z)
// on moulded granite pedestals, facing each other across the steps and turned
// a little towards the visitor.
const PEDESTAL_H = PEDESTAL[PEDESTAL.length - 1][0]
const LIONS = [
  { position: [-4.2, PEDESTAL_H, 6.75], rotationY: Math.PI / 2 - 0.3 },
  { position: [4.2, PEDESTAL_H, 6.75], rotationY: -Math.PI / 2 + 0.3 },
]
const pedestalGeo = mouldedBlock(PEDESTAL, 0.5, 0.5)

const matte = new WeakMap()
export const asFoliage = root => root.traverse(o => {
  if (!o.isMesh) return
  if (!matte.has(o.material)) {
    const m = o.material.clone()
    m.metalness = 0; m.roughness = 0.85; m.envMapIntensity = 0.35
    matte.set(o.material, m)
  }
  o.material = matte.get(o.material)
})


/* ── The approach ──────────────────────────────────────────────────── */

export default function Outer3D({ rail, reduced, settled }) {
  // swept courtyard earth; large weathered granite slabs for the forecourt and path
  const soil = useSurface('raked_dirt', [700, 700], { color: '#f2dcc4', roughness: 1 })
  const court = useSurface('granite_tile_04', [4.2, 6], { color: '#e6ddd0', roughness: 0.92 })
  const path = useSurface('granite_tile_04', [2.3, 20], { color: '#e0d6c8', roughness: 0.92 })
  const granite = useSurface('rock_tile_floor', [0.6, 0.6], { color: '#e8e3d9', roughness: 0.9 })
  return (
    <group>
      {/* in 50 m cells: two triangles 2.4 km across get too coarse a depth
          near the camera, and the earth then shows through the hall's floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 20]}>
        <planeGeometry args={[2400, 2400, 48, 48]} />
        <primitive object={soil} attach="material" />
      </mesh>
      {/* tiled forecourt in front of the steps, then the path */}
      <mesh material={court} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 13.75]}><planeGeometry args={[10, 14.5]} /></mesh>
      <mesh material={path} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 43]}><planeGeometry args={[5.5, 48]} /></mesh>

      <StripedWall position={[-33.9, 0, 0]} length={52.3} />
      <StripedWall position={[33.9, 0, 0]} length={52.3} />
      <StripedWall position={[-60, 0, -45]} length={90} rotationY={Math.PI / 2} />
      <StripedWall position={[60, 0, -45]} length={90} rotationY={Math.PI / 2} />

      <Gopuram3D position={[-30, 0, -52]} scale={0.72} gate={false} />
      <Gopuram3D position={[52, 0, -110]} scale={0.5} gate={false} />
      {/* (a little further out beside the broader Chola gopuram, so its dome still shows) */}
      <Vimana position={[GOPURAM_STYLE === 'chola' ? 13.2 : 12.2, 0, -7.5]} scale={0.8} />

      {LIONS.map((l, i) => (
        <mesh key={i} geometry={pedestalGeo} material={granite} position={[l.position[0], 0, l.position[2]]} />
      ))}

      <Scatter url={MODEL.palm} items={LITE ? PALMS_LITE : PALMS} height={6.3} tweak={asFoliage} />
      <Scatter url={MODEL.frangipani} items={LITE ? FRANGIPANI_LITE : FRANGIPANI} height={1.85} tweak={asFoliage} />
      {settled && !LITE && <Suspense fallback={null}><Scatter url={MODEL.tree2} items={BACK_TREES} tweak={asFoliage} /></Suspense>}
      <Scatter url={MODEL.lion} items={LIONS} height={2.05} />

      <Kolam rail={rail} />
      {!LITE && <Petals rail={rail} reduced={reduced} />}
      {!LITE && <SkySparkles rail={rail} reduced={reduced} />}
    </group>
  )
}
