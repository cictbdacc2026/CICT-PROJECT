import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useSurface, useTeak } from './materials'
import { makeCanvas, canvasTexture } from './canvasArt'
import { boxUV } from './models'
import { span } from './path'
import { marigoldGeometry, marigoldMaterial, mangoLeaf, mangoMaterial, budGeo, ORANGE, YELLOW, ROSE, LEAF_TONES } from './flowers'
import { LITE } from './device'
import { sunShadow } from './sunShadow'

// A small seeded generator, so every door and garland is laid out the same way
// on every load.
function seeded(seed) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 }
}

// ── Brass ────────────────────────────────────────────────────────────────
// Old cast brass: warm, dulled by handling and oil, darker in its hollows.
let tarnish = null
function tarnishMap() {
  if (tarnish) return tarnish
  const S = 128, c = makeCanvas(S, S), g = c.getContext('2d')
  g.fillStyle = '#e2e2e2'; g.fillRect(0, 0, S, S)
  const r = seeded(11)
  for (let k = 0; k < 160; k++) {
    const x = r() * S, y = r() * S, rad = 3 + r() * 18
    const v = r() < 0.65 ? Math.round(70 + r() * 70) : 255
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad)
      grad.addColorStop(0, `rgba(${v},${v},${v},${(0.25 + r() * 0.3).toFixed(2)})`)
      grad.addColorStop(1, `rgba(${v},${v},${v},0)`)
      g.fillStyle = grad
      g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2)
    }
  }
  tarnish = canvasTexture(c)
  tarnish.wrapS = tarnish.wrapT = THREE.RepeatWrapping
  return tarnish
}
function brassMaterial(env) {
  return new THREE.MeshStandardMaterial({ color: '#d6a95a', map: tarnishMap(), metalness: 0.88, roughness: 0.4, envMapIntensity: env })
}

// A conical boss (kumizh) as fixed to temple doors, pointing along +z, on an
// eight-petalled washer. Unit size: scaled to the door's frame.
const bossGeo = new THREE.LatheGeometry(
  [[0, 0], [0.5, 0], [0.52, 0.06], [0.46, 0.14], [0.36, 0.2], [0.26, 0.34], [0.2, 0.52], [0.16, 0.66], [0.2, 0.74], [0.14, 0.84], [0.05, 0.94], [0, 0.96]]
    .map(([x, y]) => new THREE.Vector2(x, y)),
  20,
).rotateX(Math.PI / 2)
const rosetteGeo = (() => {
  const s = new THREE.Shape(), P = 8
  for (let i = 0; i <= P * 8; i++) {
    const a = (i / (P * 8)) * Math.PI * 2
    const r = 0.62 + 0.38 * Math.pow(Math.abs(Math.cos((a * P) / 2)), 0.6)
    const x = Math.cos(a) * r, y = Math.sin(a) * r
    if (i) s.lineTo(x, y); else s.moveTo(x, y)
  }
  return new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.04, bevelSegments: 2, curveSegments: 4 })
})()
const ringGeo = new THREE.TorusGeometry(1, 0.13, 10, 32)

// ── Leaves ───────────────────────────────────────────────────────────────
// A piece of the door's teak with its grain the right way: along a stile,
// across a rail. Each piece starts at its own place in the texture.
export function woodPiece(w, h, d, x, y, z, { across = false, radius = 0.006, seed = 1 } = {}) {
  const g0 = radius > 0 ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d)
  g0.translate(x, y, z)
  const g = g0.index ? g0.toNonIndexed() : g0
  boxUV(g)
  const uv = g.attributes.uv, r = seeded(seed * 97 + 13), du = r() * 9, dv = r() * 9
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i)
    if (across) uv.setXY(i, v + du, u + dv); else uv.setXY(i, u + du, v + dv)
  }
  return g
}

// A raised (fielded) panel: a flat field with bevelled sides down to the
// recess it sits in. Base rectangle w × h at z0, field `depth` above it.
function raisedPanel(w, h, depth, bevel, x, y, z0, seed) {
  const A = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([px, py]) => [x + px, y + py, z0])
  const B = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
    .map(([px, py]) => [x + px - Math.sign(px) * bevel, y + py - Math.sign(py) * bevel, z0 + depth])
  const P = []
  const quad = (a, b, c, d) => P.push(...a, ...b, ...c, ...a, ...c, ...d)
  quad(B[0], B[1], B[2], B[3])
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(A[i], A[j], B[j], B[i]) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.computeVertexNormals()
  boxUV(g)
  const uv = g.attributes.uv, r = seeded(seed * 31 + 7), du = r() * 9, dv = r() * 9
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + du, uv.getY(i) + dv)
  return g
}

/**
 * One leaf's carpentry, hinge edge at x = 0, meeting edge at x = w, floor at
 * y = 0, face towards +z: a back slab, a frame of stiles and rails standing
 * proud of it, fielded panels in two columns, and a tall kick rail. Returns
 * the merged wood geometry and where the brass goes.
 */
function leafLayout(w, h, T) {
  const S = Math.min(0.15, Math.max(0.1, w * 0.095)) // stile
  const M = S * 0.8                                 // muntin between the columns
  const R = S * 0.9                                 // rail
  const BOT = S * 2                                 // kick rail
  const cols = 2
  const pw = (w - 2 * S - (cols - 1) * M) / cols
  const usable = h - R - BOT
  const rows = Math.max(3, Math.round(usable / (pw * 1.12 + R)))
  const ph = (usable - (rows - 1) * R) / rows
  const zf = T / 2 - 0.03       // the recessed face the panels sit in
  const fz = zf + 0.015, fd = 0.05 // frame members: front at zf + 0.04
  const parts = []
  let seed = 1
  parts.push(woodPiece(w, h, T - 0.03, w / 2, h / 2, -0.015, { radius: 0.004, seed: seed++ }))
  parts.push(woodPiece(S, h, fd, S / 2, h / 2, fz, { seed: seed++ }))
  parts.push(woodPiece(S, h, fd, w - S / 2, h / 2, fz, { seed: seed++ }))
  parts.push(woodPiece(w - 2 * S, BOT, fd, w / 2, BOT / 2, fz, { across: true, seed: seed++ }))
  parts.push(woodPiece(w - 2 * S, R, fd, w / 2, h - R / 2, fz, { across: true, seed: seed++ }))
  const colX = c => S + c * (pw + M)
  for (let c = 0; c < cols - 1; c++) {
    parts.push(woodPiece(M, usable, fd, colX(c) + pw + M / 2, BOT + usable / 2, fz, { seed: seed++ }))
  }
  const railY = []
  for (let k = 1; k < rows; k++) {
    const y = BOT + k * ph + (k - 0.5) * R
    railY.push(y)
    for (let c = 0; c < cols; c++) parts.push(woodPiece(pw, R, fd, colX(c) + pw / 2, y, fz, { across: true, seed: seed++ }))
  }
  const panels = []
  for (let k = 0; k < rows; k++) for (let c = 0; c < cols; c++) {
    const x = colX(c) + pw / 2, y = BOT + k * (ph + R) + ph / 2
    panels.push([x, y])
    parts.push(raisedPanel(pw - 0.006, ph - 0.006, 0.018, Math.min(0.05, pw * 0.11), x, y, zf, seed++))
  }
  const geometry = mergeGeometries(parts, false)
  parts.forEach(p => p.dispose())
  // bosses where the rails cross the stiles and the muntin
  const xs = [S / 2, ...Array.from({ length: cols - 1 }, (_, c) => colX(c) + pw + M / 2), w - S / 2]
  const ys = [BOT - R * 0.55, ...railY, h - R / 2]
  const bosses = ys.flatMap(y => xs.map(x => [x, y]))
  return { geometry, bosses, panels, S, BOT, front: zf + 0.04, zf }
}

/** One leaf, hinged at its outer edge; `side` 1 = right of centre, -1 = left. */
function Leaf({ side, width, height, T, rail, open, wood, brass, layout }) {
  const ref = useRef(), bosses = useRef(), washers = useRef(), roses = useRef()
  const k = layout.S // brass sized to the frame
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
    layout.bosses.forEach(([x, y], i) => {
      bosses.current.setMatrixAt(i, m.compose(p.set(x, y, layout.front + 0.004), q, s.setScalar(k * 0.8)))
      washers.current.setMatrixAt(i, m.compose(p.set(x, y, layout.front + 0.002), q, s.set(k * 0.62, k * 0.62, k * 0.12)))
    })
    layout.panels.forEach(([x, y], i) => {
      roses.current.setMatrixAt(i, m.compose(p.set(x, y, layout.zf + 0.0205), q, s.set(k * 0.5, k * 0.5, k * 0.1)))
    })
    for (const r of [bosses, washers, roses]) r.current.instanceMatrix.needsUpdate = true
  }, [layout, k])
  useFrame(() => {
    const y = -side * span(rail.smooth, open[0], open[1]) * 1.45
    if (ref.current.rotation.y !== y) { ref.current.rotation.y = y; sunShadow.stale = true }
  })
  const knockY = Math.min(1.35, height * 0.36)
  const knockX = width - layout.S - 0.16
  return (
    <group ref={ref} position={[side * width, 0, 0]}>
      <group scale={[-side, 1, 1]}>
        <mesh geometry={layout.geometry} material={wood} />
        <instancedMesh ref={bosses} args={[bossGeo, brass, layout.bosses.length]} />
        <instancedMesh ref={washers} args={[rosetteGeo, brass, layout.bosses.length]} />
        <instancedMesh ref={roses} args={[rosetteGeo, brass, layout.panels.length]} />
        {/* brass sheathing on the kick rail, and the strip along the meeting edge */}
        <mesh material={brass} position={[width / 2, layout.BOT * 0.42, layout.front + 0.003]}>
          <boxGeometry args={[width - 0.03, layout.BOT * 0.62, 0.006]} />
        </mesh>
        <mesh material={brass} position={[width - 0.016, height / 2, layout.front - 0.01]}>
          <boxGeometry args={[0.032, height - 0.02, 0.03]} />
        </mesh>
        {/* a ring knocker hanging from its boss */}
        <mesh geometry={bossGeo} material={brass} position={[knockX, knockY + 0.085, layout.zf + 0.02]} scale={k * 0.7} />
        <mesh geometry={ringGeo} material={brass} position={[knockX, knockY, layout.zf + 0.045]} scale={0.075} />
      </group>
    </group>
  )
}

// ── Thoranam: mango leaves and marigold strands across the lintel ─────────
/**
 * The thoranam, laid out from the lintel's underside at y = 0 down: a string of
 * mango leaves along the top, marigold swags between hanging points, a strand
 * hanging from each point (long at the ends and middle, shorter between) with
 * a rose and jasmine buds at its tip, and a line of jasmine along the string.
 */
function thoranamLayout(width, lite) {
  const r = seeded(Math.round(width * 1000))
  const flowers = [], buds = [], leaves = []
  const R = 0.039, STEP = R * 1.5
  const pick = a => a[Math.floor(r() * a.length)]
  const push = (x, y, z, angle, palette, s = 1) => flowers.push({
    p: [x + (r() - 0.5) * 0.006, y, z + (r() - 0.5) * 0.01], a: angle, spin: r() * Math.PI * 2,
    s: R * s * (0.88 + r() * 0.24), c: typeof palette === 'string' ? palette : pick(palette),
  })
  const span_ = width + 0.14
  // mango leaves along the string
  const leafStep = lite ? 0.09 : 0.068
  for (let x = -span_ / 2; x <= span_ / 2 + 1e-6; x += leafStep) {
    leaves.push({ p: [x + (r() - 0.5) * 0.01, 0.07, 0.014], rz: (r() - 0.5) * 0.3, ry: (r() - 0.5) * 0.5, rx: -0.05 - r() * 0.12, s: 0.9 + r() * 0.25, c: pick(LEAF_TONES) })
  }
  // hanging points across the opening
  const n = Math.max(5, Math.round(width / (lite ? 0.34 : 0.26)))
  const hang = Array.from({ length: n + 1 }, (_, i) => -width / 2 + 0.04 + (i * (width - 0.08)) / n)
  // swags: two ropes, orange over yellow, drooping between the points
  for (let i = 0; i < n; i++) {
    const x0 = hang[i], x1 = hang[i + 1], droop = 0.11
    for (const [dz, d, pal] of [[0.06, droop, i % 2 ? YELLOW : ORANGE], [0.095, droop * 0.6, i % 2 ? ORANGE : YELLOW]]) {
      const len = (x1 - x0) * (1 + 2.6 * (d / (x1 - x0)) ** 2)
      const m = Math.max(3, Math.round(len / STEP))
      for (let k = 0; k <= m; k++) {
        const t = k / m, x = x0 + (x1 - x0) * t, y = 0.01 - d * 4 * t * (1 - t)
        const slope = -d * 4 * (1 - 2 * t) / (x1 - x0)
        push(x, y, dz, Math.atan2(slope, 1) - Math.PI / 2, pal)
      }
    }
  }
  // strands
  hang.forEach((x, i) => {
    const t = i / n
    const L = 0.55 + 0.45 * (0.5 + 0.5 * Math.cos(t * Math.PI * 2)) + (r() - 0.5) * 0.05
    const pal = i % 2 ? YELLOW : ORANGE
    let y = -0.02, k = 0
    const sway = (r() - 0.5) * 0.02
    while (y > -L) {
      push(x + Math.sin(k * 0.6) * 0.005 + sway * (-y), y, 0.08 + Math.sin(k * 0.9) * 0.005, 0, k % 7 === 6 ? (i % 2 ? ORANGE : YELLOW) : pal)
      y -= STEP; k++
    }
    // a rose, then jasmine buds, at the tip
    push(x + sway * L, y - 0.005, 0.08, 0, ROSE, 1.2)
    if (!lite) for (let b = 0; b < 4; b++) {
      const a = (b / 4) * Math.PI * 2 + r()
      buds.push({ p: [x + sway * L + Math.cos(a) * 0.02, y - 0.05, 0.08 + Math.sin(a) * 0.02], rx: Math.PI + Math.sin(a) * 0.4, rz: Math.cos(a) * 0.4, s: 0.03 })
    }
  })
  // jasmine along the string, just above the swags
  if (!lite) for (let x = -width / 2; x <= width / 2; x += 0.021) {
    buds.push({ p: [x, 0.035 + (r() - 0.5) * 0.008, 0.115], rx: Math.PI / 2 + (r() - 0.5) * 0.6, rz: (r() - 0.5) * 1.2, s: 0.022 + r() * 0.006 })
  }
  return { flowers, buds, leaves }
}

function Thoranam({ width, y, z, env = 1 }) {
  const flowersRef = useRef(), budsRef = useRef(), leavesRef = useRef()
  const layout = useMemo(() => thoranamLayout(width, LITE), [width])
  const mats = useMemo(() => {
    return {
      flower: marigoldMaterial(env),
      bud: new THREE.MeshStandardMaterial({ color: '#f3efe4', roughness: 0.55, envMapIntensity: 0.5 * env }),
      leaf: mangoMaterial(env),
    }
  }, [env])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color()
    layout.flowers.forEach((f, i) => {
      // the squashed axis (local y) along the string the head is threaded on
      q.setFromEuler(e.set(0, 0, f.a)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.spin))
      flowersRef.current.setMatrixAt(i, m.compose(p.set(...f.p), q, s.setScalar(f.s)))
      flowersRef.current.setColorAt(i, c.set(f.c))
    })
    layout.buds.forEach((b, i) => {
      q.setFromEuler(e.set(b.rx, 0, b.rz))
      budsRef.current.setMatrixAt(i, m.compose(p.set(...b.p), q, s.set(b.s * 0.55, b.s, b.s * 0.55)))
    })
    layout.leaves.forEach((l, i) => {
      q.setFromEuler(e.set(l.rx, l.ry, l.rz, 'YXZ'))
      leavesRef.current.setMatrixAt(i, m.compose(p.set(...l.p), q, s.setScalar(l.s)))
      leavesRef.current.setColorAt(i, c.set(l.c))
    })
    for (const r of [flowersRef, budsRef, leavesRef]) {
      if (!r.current) continue
      r.current.instanceMatrix.needsUpdate = true
      if (r.current.instanceColor) r.current.instanceColor.needsUpdate = true
      r.current.computeBoundingSphere()
    }
  }, [layout])
  return (
    <group position={[0, y, z]}>
      <instancedMesh ref={leavesRef} args={[mangoLeaf(), mats.leaf, layout.leaves.length]} />
      <instancedMesh ref={flowersRef} args={[marigoldGeometry(LITE), mats.flower, layout.flowers.length]} />
      {layout.buds.length > 0 && <instancedMesh ref={budsRef} args={[budGeo, mats.bud, layout.buds.length]} />}
      {/* the cord the leaves are folded over */}
      <mesh position={[0, 0.07, 0.01]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.005, 0.005, width + 0.16, 5]} />
        <meshStandardMaterial color="#7a2a18" roughness={0.9} />
      </mesh>
    </group>
  )
}

// ── Frame carving ────────────────────────────────────────────────────────
// Carved creeper (patra-latha) for the middle band of the door frame: a
// winding stem with scrolls and leaves between raised fillets, drawn once as a
// height map (light = raised, dark = cut back) and softened like worn stone.
let creeper = null
function creeperBump() {
  if (creeper) return creeper
  const W = 128, H = 256, c = makeCanvas(W, H), g = c.getContext('2d')
  g.fillStyle = '#4a4a4a'; g.fillRect(0, 0, W, H)
  g.filter = 'blur(1.2px)'
  g.lineCap = 'round'; g.lineJoin = 'round'
  const stem = y => W / 2 + Math.sin((y / H) * Math.PI * 2) * 26
  g.strokeStyle = '#e6e6e6'; g.lineWidth = 8
  g.beginPath()
  for (let y = -10; y <= H + 10; y += 3) g.lineTo(stem(y), y)
  g.stroke()
  // a scroll in each bay of the stem, with a leaf curling off it
  for (let k = 0; k < 2; k++) {
    const y = H / 4 + k * (H / 2), s = k ? 1 : -1, cx = W / 2 + s * 4, cy = y
    g.lineWidth = 6; g.beginPath()
    for (let a = 0; a < Math.PI * 3.2; a += 0.12) {
      const rr = 24 * (1 - a / (Math.PI * 3.6))
      g.lineTo(cx - s * Math.cos(a) * rr, cy + Math.sin(a) * rr)
    }
    g.stroke()
    g.fillStyle = '#d8d8d8'
    for (const [dy, rot] of [[-40, -0.6], [40, 0.6]]) {
      g.save(); g.translate(stem(y + dy) + s * 18, y + dy); g.rotate(rot * s)
      g.beginPath(); g.ellipse(0, 0, 14, 6, 0, 0, Math.PI * 2); g.fill()
      g.strokeStyle = '#6a6a6a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-12, 0); g.lineTo(12, 0); g.stroke()
      g.restore()
    }
  }
  g.filter = 'none'
  // raised fillets at both edges, with a groove inside each
  g.fillStyle = '#e2e2e2'; g.fillRect(0, 0, 10, H); g.fillRect(W - 10, 0, 10, H)
  g.fillStyle = '#2e2e2e'; g.fillRect(10, 0, 3, H); g.fillRect(W - 13, 0, 3, H)
  creeper = canvasTexture(c, false)
  creeper.wrapS = creeper.wrapT = THREE.RepeatWrapping
  return creeper
}

// A lotus medallion for the block at the middle of the lintel.
let lotus = null
function lotusBump() {
  if (lotus) return lotus
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d')
  g.fillStyle = '#4a4a4a'; g.fillRect(0, 0, S, S)
  g.filter = 'blur(1.2px)'
  g.translate(S / 2, S / 2)
  for (const [n, r0, r1, v] of [[16, 70, 112, '#d4d4d4'], [12, 40, 78, '#e4e4e4'], [8, 18, 46, '#f0f0f0']]) {
    for (let i = 0; i < n; i++) {
      g.save(); g.rotate((i / n) * Math.PI * 2)
      g.beginPath(); g.moveTo(0, r0); g.quadraticCurveTo(((r1 - r0) * 0.55), (r0 + r1) / 2, 0, r1); g.quadraticCurveTo(-((r1 - r0) * 0.55), (r0 + r1) / 2, 0, r0)
      g.fillStyle = v; g.fill()
      g.strokeStyle = '#555'; g.lineWidth = 1.5; g.stroke()
      g.restore()
    }
  }
  g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.fillStyle = '#fafafa'; g.fill()
  g.lineWidth = 5; g.strokeStyle = '#dcdcdc'; g.beginPath(); g.arc(0, 0, 120, 0, Math.PI * 2); g.stroke()
  lotus = canvasTexture(c, false)
  return lotus
}

// A rectangle of boxes (two posts and a head) baked into one geometry with
// world-scale UVs, so the granite grain runs at the same size everywhere.
function frameGeo(w, h, band, depth, z) {
  const parts = [
    new THREE.BoxGeometry(band, h + band, depth).translate(-(w / 2 + band / 2), (h + band) / 2, z),
    new THREE.BoxGeometry(band, h + band, depth).translate(w / 2 + band / 2, (h + band) / 2, z),
    new THREE.BoxGeometry(w, band, depth).translate(0, h + band / 2, z),
  ].map(g => g.toNonIndexed())
  const pos = parts.flatMap(g => Array.from(g.attributes.position.array))
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.computeVertexNormals()
  boxUV(geo)
  return geo
}

/**
 * Temple doorway: a granite frame of three stepped bands (the middle one carved
 * with a creeper), a projecting lintel with a lotus medallion, a raised sill,
 * two panelled teak leaves with brass bosses that swing inwards between rail
 * positions open[0] → open[1], and a thoranam of mango leaves and marigolds.
 * The opening is centred on x = 0 with its floor at y = 0, facing +z; `height`
 * is the clear opening. `indoor` dims the sky's reflection in the brass.
 */
export default function TempleDoor({ rail, position, width = 3.6, height = 6.2, open, garland = true, indoor = false }) {
  const env = indoor ? 0.35 : 1
  const wood = useTeak([1, 1], { color: indoor ? '#c9b5a4' : '#b9a594', envMapIntensity: 0.5 * env })
  const brass = useMemo(() => brassMaterial(1.1 * env), [env])
  const granite = useSurface('rock_tile_floor', [0.55, 0.55], { color: '#e4ded2', roughness: 0.88 })
  // the creeper is cut into the same granite (its grain via the stone texture)
  const carved = useMemo(() => {
    const bump = creeperBump().clone()
    bump.needsUpdate = true
    bump.repeat.set(1, (height + 0.4) / 0.55)
    const map = granite.map.clone()
    map.repeat.set(0.12, (height + 0.4) / 1.8)
    map.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map, color: '#cfc8bb', roughness: 0.9, bumpMap: bump, bumpScale: 2.4 })
  }, [height, granite])
  const medallion = useMemo(() => {
    const map = granite.map.clone()
    map.repeat.set(0.3, 0.3)
    map.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map, color: '#d6cfc2', roughness: 0.9, bumpMap: lotusBump(), bumpScale: 3 })
  }, [granite])

  const SILL = 0.18 // raised threshold stone
  const leafH = height - SILL
  const T = 0.13
  const layout = useMemo(() => leafLayout(width / 2, leafH, T), [width, leafH])
  useEffect(() => () => layout.geometry.dispose(), [layout])
  // bands from the opening outwards: [width, front of band (z)]
  const inner = 0.14, middle = 0.2, outer = 0.26
  const frames = useMemo(() => ({
    inner: frameGeo(width, height, inner, 0.5, 0.25),
    outer: frameGeo(width + (inner + middle) * 2, height + inner + middle, outer, 0.8, 0.38),
  }), [width, height])
  const mw = width + inner * 2 // the carved band sits around the inner band
  const top = height + inner + middle + outer

  return (
    <group position={position}>
      <mesh material={granite} position={[0, SILL / 2, 0.3]}><boxGeometry args={[width + 0.2, SILL, 0.8]} /></mesh>
      <group position-y={SILL}>
        <Leaf side={1} width={width / 2} height={leafH} T={T} rail={rail} open={open} wood={wood} brass={brass} layout={layout} />
        <Leaf side={-1} width={width / 2} height={leafH} T={T} rail={rail} open={open} wood={wood} brass={brass} layout={layout} />
      </group>

      <mesh geometry={frames.inner} material={granite} />
      {/* bead moulding on the inner band */}
      {[-1, 1].map(s => (
        <mesh key={s} material={granite} position={[s * (width / 2 + inner - 0.02), height / 2, 0.52]}>
          <cylinderGeometry args={[0.035, 0.035, height, 10]} />
        </mesh>
      ))}
      {/* carved middle band */}
      {[-1, 1].map(s => (
        <mesh key={s} material={carved} position={[s * (mw / 2 + middle / 2), (height + inner + middle) / 2, 0.3]}>
          <boxGeometry args={[middle, height + inner + middle, 0.62]} />
        </mesh>
      ))}
      <mesh material={carved} position={[0, height + inner + middle / 2, 0.3]} rotation-z={Math.PI / 2}>
        <boxGeometry args={[middle, mw, 0.62]} />
      </mesh>
      <mesh geometry={frames.outer} material={granite} />
      {/* projecting lintel cornice and a lotus medallion at its middle */}
      <mesh material={granite} position={[0, top + 0.09, 0.42]}><boxGeometry args={[width + (inner + middle + outer) * 2 + 0.4, 0.18, 0.96]} /></mesh>
      <mesh material={medallion} position={[0, height + inner + middle / 2, 0.64]}><boxGeometry args={[0.36, 0.36, 0.06]} /></mesh>

      {garland && <Thoranam width={width} y={height} z={0.52} env={env} />}
    </group>
  )
}
