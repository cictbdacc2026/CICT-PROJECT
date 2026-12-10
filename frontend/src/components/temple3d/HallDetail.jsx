import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { makeCanvas, canvasTexture } from './canvasArt'
import { flameMat, flicker } from './lamp'
import { sampleLight } from './path'
import { LITE } from './device'

// The hall's furniture of light and carving: brass lamps hung on chains in
// the bays beside the aisle, each throwing a warm pool on the floor; lotus
// medallions carved in the ceiling slabs over the aisle; dust turning in the
// shafts of light from the windows. Light comes from emissive flames and
// additive pools rather than from many real lights, so it stays cheap.

// ── shared drawings ──────────────────────────────────────────────────────
let poolTex = null
function poolTexture() {
  if (poolTex) return poolTex
  const S = 128, c = makeCanvas(S, S), g = c.getContext('2d')
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  grad.addColorStop(0, 'rgba(255,196,120,1)'); grad.addColorStop(0.35, 'rgba(255,170,90,0.5)')
  grad.addColorStop(0.7, 'rgba(255,150,70,0.12)'); grad.addColorStop(1, 'rgba(255,140,60,0)')
  g.fillStyle = grad; g.fillRect(0, 0, S, S)
  poolTex = canvasTexture(c)
  return poolTex
}

// A carved lotus: rings of petals round a seed pod, in a moulded circle,
// drawn as a height map for the ceiling slabs.
let lotusTex = null
export function lotusRelief() {
  if (lotusTex) return lotusTex
  const S = 512, c = makeCanvas(S, S), g = c.getContext('2d')
  g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, S, S)
  g.translate(S / 2, S / 2)
  g.filter = 'blur(1.5px)'
  // the moulded rings round it
  for (const [r, w, v] of [[236, 10, '#cfcfcf'], [214, 6, '#9a9a9a'], [200, 4, '#c8c8c8']]) {
    g.lineWidth = w; g.strokeStyle = v; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke()
  }
  for (const [n, r0, r1, v, off] of [[24, 120, 196, '#d0d0d0', 0], [16, 76, 150, '#e2e2e2', 0.5], [12, 40, 104, '#efefef', 0], [8, 24, 62, '#f6f6f6', 0.5]]) {
    for (let i = 0; i < n; i++) {
      g.save(); g.rotate(((i + off) / n) * Math.PI * 2)
      const wd = (Math.PI * r1) / n * 1.05
      g.beginPath(); g.moveTo(0, r0)
      g.bezierCurveTo(wd, r0 + (r1 - r0) * 0.35, wd * 0.6, r1 - (r1 - r0) * 0.1, 0, r1)
      g.bezierCurveTo(-wd * 0.6, r1 - (r1 - r0) * 0.1, -wd, r0 + (r1 - r0) * 0.35, 0, r0)
      g.fillStyle = v; g.fill()
      g.strokeStyle = '#4a4a4a'; g.lineWidth = 2; g.stroke()
      g.strokeStyle = '#8a8a8a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, r0 + 6); g.lineTo(0, r1 - 8); g.stroke()
      g.restore()
    }
  }
  g.beginPath(); g.arc(0, 0, 26, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill()
  g.fillStyle = '#8a8a8a'
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; g.beginPath(); g.arc(Math.cos(a) * 14, Math.sin(a) * 14, 3, 0, Math.PI * 2); g.fill() }
  lotusTex = canvasTexture(c, false)
  return lotusTex
}

// ── hanging lamps (thooku vilakku) ────────────────────────────────────────
// Profile in metres, y up from the bottom of the oil bowl: the drop finial
// below it, the bowl with its rim, the stem, and the bell-shaped canopy.
const BOWL = [[0, -0.2], [0.012, -0.18], [0.026, -0.14], [0.018, -0.1], [0.034, -0.06], [0.05, -0.02], [0.07, 0], [0.11, 0.022], [0.145, 0.05], [0.16, 0.072], [0.168, 0.082], [0.158, 0.086], [0.14, 0.078], [0.02, 0.07], [0, 0.07]]
const CANOPY = [[0, 0.3], [0.018, 0.3], [0.018, 0.36], [0.03, 0.37], [0.1, 0.4], [0.125, 0.43], [0.1, 0.46], [0.05, 0.5], [0.026, 0.54], [0.03, 0.57], [0.016, 0.6], [0, 0.61]]
const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg)
const STEM_TOP = 0.3, RING = 0.61
const linkGeo = new THREE.TorusGeometry(0.011, 0.0028, 4, 10).scale(1, 1.7, 1)
const spoutGeo = new THREE.ConeGeometry(0.018, 0.06, 8).rotateZ(-Math.PI / 2).translate(0.03, 0, 0)

function chainLinks(from, to, out) {
  const d = new THREE.Vector3().subVectors(to, from), len = d.length(), step = 0.03
  const n = Math.max(1, Math.round(len / step)), dir = d.clone().normalize()
  const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
  const twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)
  for (let i = 0; i < n; i++) {
    const q = q0.clone(); if (i % 2) q.multiply(twist)
    out.push({ p: from.clone().addScaledVector(dir, (i + 0.5) * (len / n)), q })
  }
}

export function HangingLamps({ positions, ceiling, brass, rail }) {
  const bowlGeo = useMemo(() => lathe(BOWL, 24), [])
  const canopyGeo = useMemo(() => lathe(CANOPY, 20), [])
  const lamps = useMemo(() => positions.map(([x, y, z]) => ({ x, y, z })), [positions])
  const links = useMemo(() => {
    const out = []
    lamps.forEach(({ x, y, z }) => {
      const top = new THREE.Vector3(x, y + RING, z)
      // three short chains from the bowl's rim to the ring, one up to the ceiling
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5
        chainLinks(new THREE.Vector3(x + Math.cos(a) * 0.15, y + 0.085, z + Math.sin(a) * 0.15), top, out)
      }
      chainLinks(top, new THREE.Vector3(x, ceiling, z), out)
    })
    return out
  }, [lamps, ceiling])
  const linkRef = useRef(), spoutRef = useRef()
  const flames = useRef([])
  const flameMats = useMemo(() => lamps.map(() => flameMat()), [lamps])
  const halo = useMemo(() => new THREE.SpriteMaterial({ map: poolTexture(), color: '#ffb877', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.32, fog: false }), [])
  const pool = useMemo(() => new THREE.MeshBasicMaterial({ map: poolTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3, toneMapped: false, fog: false }), [])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1)
    links.forEach((l, i) => linkRef.current.setMatrixAt(i, m.compose(l.p, l.q, one)))
    linkRef.current.instanceMatrix.needsUpdate = true
    linkRef.current.computeBoundingSphere()
    let k = 0
    const q = new THREE.Quaternion(), p = new THREE.Vector3()
    lamps.forEach(({ x, y, z }) => {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a)
        spoutRef.current.setMatrixAt(k++, m.compose(p.set(x + Math.cos(a) * 0.15, y + 0.078, z + Math.sin(a) * 0.15), q, one))
      }
    })
    spoutRef.current.instanceMatrix.needsUpdate = true
    spoutRef.current.computeBoundingSphere()
  }, [links, lamps])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, glow = sampleLight(rail.smooth).glow
    flames.current.forEach((f, i) => {
      if (!f) return
      const s = 1 + 0.14 * flicker(t * 1.2, 40 + i)
      f.scale.set(0.034 * (2 - s), 0.075 * s, 1)
    })
    halo.opacity = 0.3 * glow
    pool.opacity = 0.28 * glow * (1 + 0.05 * flicker(t, 3))
  })
  return (
    <group>
      <instancedMesh ref={linkRef} args={[linkGeo, brass, links.length]} />
      <instancedMesh ref={spoutRef} args={[spoutGeo, brass, lamps.length * 5]} />
      {lamps.map(({ x, y, z }, li) => (
        <group key={li}>
          <mesh geometry={bowlGeo} material={brass} position={[x, y, z]} />
          <mesh geometry={canopyGeo} material={brass} position={[x, y, z]} />
          <mesh material={brass} position={[x, y + (0.07 + STEM_TOP) / 2, z]}>
            <cylinderGeometry args={[0.008, 0.008, STEM_TOP - 0.07, 6]} />
          </mesh>
          {Array.from({ length: 5 }, (_, i) => {
            const a = (i / 5) * Math.PI * 2
            return <sprite key={i} ref={el => { flames.current[li * 5 + i] = el }} material={flameMats[li]}
              position={[x + Math.cos(a) * 0.205, y + 0.115, z + Math.sin(a) * 0.205]} scale={[0.034, 0.075, 1]} />
          })}
          <sprite material={halo} position={[x, y + 0.12, z]} scale={[1.1, 1.1, 1]} />
          <mesh material={pool} rotation-x={-Math.PI / 2} position={[x, 0.016, z]}><planeGeometry args={[3.2, 3.2]} /></mesh>
        </group>
      ))}
    </group>
  )
}

// ── ceiling medallions ───────────────────────────────────────────────────
export function CeilingLotus({ positions, y, stone, size = 1.7 }) {
  const mat = useMemo(() => {
    const m = stone.clone()
    m.bumpMap = lotusRelief(); m.bumpScale = 4
    m.normalMap = null
    m.map = stone.map.clone(); m.map.repeat.set(size, size); m.map.needsUpdate = true
    return m
  }, [stone, size])
  return positions.map(([x, z], i) => (
    <mesh key={i} material={mat} position={[x, y, z]} rotation-x={Math.PI / 2}>
      <planeGeometry args={[size, size]} />
    </mesh>
  ))
}

// ── dust in the window light ─────────────────────────────────────────────
const moteVert = /* glsl */`
  uniform float uTime; uniform float uScale;
  attribute float aSeed;
  varying float vA;
  void main() {
    vec3 p = position;
    float t = uTime * 0.06 + aSeed * 17.0;
    p.y += sin(t * 0.7 + aSeed * 6.2831) * 0.18;
    p.x += sin(t * 1.3 + aSeed * 12.0) * 0.07;
    p.z += cos(t * 1.1 + aSeed * 9.0) * 0.07;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (0.008 + 0.01 * fract(aSeed * 31.7)) * uScale / -mv.z;
    vA = 0.45 + 0.55 * sin(uTime * 0.9 + aSeed * 40.0);
  }`
const moteFrag = /* glsl */`
  uniform float uOpacity;
  varying float vA;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c);
    if (d > 0.25) discard;
    gl_FragColor = vec4(1.0, 0.9, 0.72, smoothstep(0.25, 0.0, d) * uOpacity * vA);
  }`

/** Motes in slanted shafts: each shaft [x, y, z, tilt about z, length, width]. */
export function DustMotes({ shafts, rail, per = 70 }) {
  const { size, camera } = useThree()
  const geo = useMemo(() => {
    const pos = [], seed = []
    let s = 7
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
    const v = new THREE.Vector3(), e = new THREE.Euler()
    shafts.forEach(([x, y, z, tilt, len, wid]) => {
      for (let i = 0; i < per; i++) {
        v.set((rnd() - 0.5) * wid, (rnd() - 0.5) * len, (rnd() - 0.5) * 0.7).applyEuler(e.set(0, 0, tilt))
        pos.push(x + v.x, y + v.y, z + v.z); seed.push(rnd())
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1))
    return g
  }, [shafts, per])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 800 }, uOpacity: { value: 0 } },
    vertexShader: moteVert, fragmentShader: moteFrag,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [])
  useFrame(({ clock, gl }) => {
    mat.uniforms.uTime.value = clock.elapsedTime
    mat.uniforms.uScale.value = (size.height * gl.getPixelRatio() * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    mat.uniforms.uOpacity.value = 0.38 * sampleLight(rail.smooth).glow
  })
  return <points geometry={geo} material={mat} frustumCulled={false} />
}

export const HALL_LITE = LITE
