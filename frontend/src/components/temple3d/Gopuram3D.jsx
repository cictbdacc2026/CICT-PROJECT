import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { useSurface, gold } from './materials'
import { MODEL, GOPURAM_STYLE } from './models'
import TempleDoor from './Door'
import { makeCanvas, canvasTexture } from './canvasArt'
import { mouldedBlock, ADHISHTHANA, KANTHA } from './mouldings'
import { LIGHT_ASSETS, LITE, RICH, SAVE_DATA, START_RATIO, TOUCH, aniso } from './device'
import CholaTower, { useCholaMaterials } from './GopuramChola'
import PaintedTower, { usePaintedMaterials } from './GopuramPainted'
import { CHOLA_BASE } from './cholaTower'

// The gateway tower. By default it is the scanned Uthirakosamangai gopuram.
// Two others are kept, each whole (GOPURAM_STYLE in models.jsx, or ?gopuram=
// in the address): 'painted', built from code to the scan's measure and
// painted after it (paintedTower.js); and 'chola', also built from code,
// after the Keralantakan gateway at Thanjavur (cholaTower.js). All stand on
// the same granite plinth, with the same stone-lined passage and the same
// door, so the walk through the gate is the same with any of them.
//
// The scan: the gopuram of the Uthirakosamangai temple (photogrammetry,
// Archéomatique). It supplies everything from the carved, pilastered stone
// wall up to the crown; below it stands a granite plinth in the usual stepped
// mouldings, and the gateway runs through both to the pillared hall. Scan
// units → metres:
const K = 2.4
const PLINTH_H = 2.16 // the scan was cut just above its weathered plinth
const SILL = 0.9
const DOOR_W = 2.38 // the scan's own doorway, cut open
const DOOR_TOP = PLINTH_H + 1.07 * K
const FRONT_Z = 5.16 // front face of the stone wall
const BASE_W = 14.6, BASE_D = 10.6

// Points on the scan in its own units: the crown's eight pots (x, base y, z).
const POTS_X = [-0.74, -0.49, -0.18, 0.08, 0.33, 0.59, 0.85, 1.15]
const POTS_Y = 10.27, POTS_Z = -0.15

// The GLB ships a 2K atlas for a fast first frame. The 4K atlas replaces it
// once the page has settled, where it shows: on a scene drawn 1600 pixels wide
// or more (device.js), and on a phone or tablet, on whose screen the tower
// comes so close at the gate that its photographs are seen finer than the 2K
// holds, if it can hold the 4K: a capable one (RICH), or one whose browser
// says it has 4 GB or more (Safari says nothing: there, a capable one only).
// Not with data saver on, nor where the chip takes no texture that large. It
// is decoded before it is put on, off the page's own thread, so nothing stops
// when it is; the 2K is let go.
function wantsSharper(gl) {
  if (SAVE_DATA || gl.capabilities.maxTextureSize < 4096) return false
  if (!LIGHT_ASSETS) return window.innerWidth * Math.max(window.devicePixelRatio || 1, START_RATIO) >= 1600
  return RICH || (TOUCH && navigator.deviceMemory >= 4)
}
// (Safari decodes an <img> off its thread too; three's GLTFLoader also keeps
// away from its createImageBitmap)
const SAFARI = typeof navigator !== 'undefined' && /^((?!chrome|android).)*safari/i.test(navigator.userAgent)
function decodedPicture(url) {
  if (!SAFARI && typeof createImageBitmap === 'function') {
    return fetch(url)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob() })
      .then(blob => createImageBitmap(blob, { premultiplyAlpha: 'none' }))
  }
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  return img.decode().then(() => img)
}
// once for the page: the three towers (the gate and the two far off) share
// the material, which outlives each of them
let upgraded = false
function useSharperTower(material, gl) {
  useEffect(() => {
    if (upgraded || !material || !wantsSharper(gl)) return
    upgraded = true
    setTimeout(() => {
      decodedPicture(MODEL.gopuram4k).then(picture => {
        const old = material.map
        const tex = new THREE.Texture(picture)
        tex.flipY = false
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = TOWER_ANISO
        if (old) { tex.wrapS = old.wrapS; tex.wrapT = old.wrapT }
        tex.needsUpdate = true
        material.map = tex
        material.needsUpdate = true
        old?.dispose()
      }).catch(() => { upgraded = false })
    }, LIGHT_ASSETS ? 2500 : 4000)
  }, [material, gl])
}

// The scan's daylight is baked into its photographs, so it is shown unlit, in
// its true painted colours (as the scan is presented on Sketchfab).
const unlit = new WeakMap()
// texture filtering at the steep angles the tower is seen at from below (less
// on the light scene's slower chips)
const TOWER_ANISO = LITE ? 4 : aniso(8)
function unlitMaterial(scene) {
  if (!unlit.has(scene)) {
    let map = null
    scene.traverse(o => { if (o.isMesh && !map) map = o.material.map })
    // (seen from below, the tower's faces are steep: filtered for that angle)
    if (map) map.anisotropy = TOWER_ANISO
    unlit.set(scene, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, toneMapped: false }))
  }
  return unlit.get(scene)
}

const kalasamGeo = new THREE.LatheGeometry(
  [[0, 0], [0.3, 0.05], [0.44, 0.36], [0.27, 0.7], [0.13, 0.8], [0.2, 0.92], [0.09, 1.05], [0.06, 1.55], [0, 1.75]].map(([x, y]) => new THREE.Vector2(x, y)),
  18,
)

// The scan's doorway is ragged: bits of its reveal reach into the opening just
// behind the door, where they would flash through the gap at the hinges as the
// leaves swing in. Every scan triangle that touches the stone-lined passage is
// dropped (the lining and the door frame cover the ragged edge left behind).
// `toGate` maps the mesh into Gopuram3D's own frame. Done once per geometry.
const trimmed = new WeakSet()
function trimDoorway(mesh, toGate) {
  const geo = mesh.geometry
  if (trimmed.has(geo)) return
  trimmed.add(geo)
  const pos = geo.attributes.position
  const n = geo.index ? geo.index.count : pos.count
  const at = i => (geo.index ? geo.index.getX(i) : i)
  const hx = DOOR_W / 2 - 0.005
  const inside = new Uint8Array(pos.count)
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toGate)
    inside[i] = Math.abs(v.x) < hx && v.y > SILL && v.y < DOOR_TOP && v.z < FRONT_Z + 0.6 && v.z > FRONT_Z - BASE_D - 0.5 ? 1 : 0
  }
  const keep = []
  for (let t = 0; t < n; t += 3) {
    const a = at(t), b = at(t + 1), c = at(t + 2)
    if (!inside[a] && !inside[b] && !inside[c]) keep.push(a, b, c)
  }
  if (keep.length < n) geo.setIndex(keep)
}

// The scan, centred on the gateway axis, with its base (scan y = 0) at the top
// of the plinth; gilded kalasams sit on the crown's pots.
function ScanTower() {
  const { scene } = useGLTF(MODEL.gopuram)
  const material = unlitMaterial(scene)
  const gl = useThree(state => state.gl)
  const { tower, centre } = useMemo(() => {
    const root = scene.clone(true)
    root.updateMatrixWorld(true)
    const c = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3())
    root.position.set(-c.x * K, 0, -c.z * K)
    root.scale.setScalar(K)
    root.updateMatrixWorld(true)
    const lift = new THREE.Matrix4().makeTranslation(0, PLINTH_H, 0)
    root.traverse(o => {
      if (!o.isMesh) return
      o.material = material
      trimDoorway(o, lift.clone().multiply(o.matrixWorld))
    })
    return { tower: root, centre: c }
  }, [scene, material])
  useSharperTower(material, gl)
  return (
    <group position-y={PLINTH_H}>
      <primitive object={tower} />
      {POTS_X.map(x => (
        <mesh key={x} geometry={kalasamGeo} material={gold} scale={0.62}
          position={[(x - centre.x) * K, POTS_Y * K, (POTS_Z - centre.z) * K]} />
      ))}
    </group>
  )
}

// A gilded plaque over the modern name board on the first tier.
function goldPanelTexture() {
  const W = 512, H = 144
  const c = makeCanvas(W, H)
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 0, H)
  grad.addColorStop(0, '#ffd978'); grad.addColorStop(0.55, '#e8a63a'); grad.addColorStop(1, '#b56c1c')
  g.fillStyle = grad; g.fillRect(0, 0, W, H)
  g.fillStyle = '#fff2bf'; g.strokeStyle = '#7a4512'; g.lineWidth = 2
  for (let x = 12; x < W; x += 20) for (const y of [12, H - 12]) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); g.stroke() }
  for (let x = 40; x < W - 20; x += 36) {
    g.fillStyle = (x / 36) % 2 < 1 ? '#d2461e' : '#fff0b0'
    g.beginPath(); g.arc(x, H / 2, 13, 0, Math.PI * 2); g.fill(); g.stroke()
  }
  return canvasTexture(c)
}

function GoldPlaque() {
  const material = useMemo(() => new THREE.MeshStandardMaterial({
    map: goldPanelTexture(), metalness: 0.55, roughness: 0.38, emissive: '#7a4a10', emissiveIntensity: 0.3,
  }), [])
  return (
    <mesh material={material} position={[0, PLINTH_H + 1.55 * K, 5.5]}>
      <boxGeometry args={[2.5, 0.72, 0.08]} />
    </mesh>
  )
}

// Granite plinth (adhishthana), profiled and faceted, with small pilasters
// (kampa) set into the recessed kantha band, as on Chola-period temple bases.
const GAP = DOOR_W + 1.24 // room for the three-band stone door frame
const KAMPA = new THREE.BoxGeometry(0.14, KANTHA.to - KANTHA.from, 0.09)

function Plinth({ gate, stone, hw = BASE_W / 2, hd = BASE_D / 2 }) {
  const geo = useMemo(() => mouldedBlock(ADHISHTHANA, hw, hd, gate ? { gap: GAP, gapFrom: SILL } : {}), [gate, hw, hd])
  const kampa = useMemo(() => {
    const out = [], y = (KANTHA.from + KANTHA.to) / 2, p = KANTHA.depth + 0.04
    for (let x = -hw + 0.3; x <= hw - 0.3; x += 0.78) {
      if (gate && Math.abs(x) < GAP / 2 + 0.2) continue
      out.push([x, y, hd + p, 0], [x, y, -hd - p, 0])
    }
    for (let z = -hd + 0.3; z <= hd - 0.3; z += 0.78) out.push([hw + p, y, z, Math.PI / 2], [-hw - p, y, z, Math.PI / 2])
    return out
  }, [gate, hw, hd])
  const ref = useRef()
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    kampa.forEach(([x, y, z, r], i) => ref.current.setMatrixAt(i, m.makeRotationY(r).setPosition(x, y, z)))
    ref.current.instanceMatrix.needsUpdate = true
  }, [kampa])
  return (
    <group>
      <mesh geometry={geo} material={stone} />
      <instancedMesh ref={ref} args={[KAMPA, stone, kampa.length]} />
    </group>
  )
}

// Stone lining of the passage, so the inside of the scanned shell is never seen.
function Passage({ tread }) {
  const len = BASE_D + 0.2, mid = (FRONT_Z - BASE_D / 2) / 2
  const h = DOOR_TOP - SILL
  // block-sized granite on the long passage walls and the slab ceiling
  const walls = useSurface('rock_tile_floor', [len / 1.8, h / 1.8], { color: '#d8d1c5', roughness: 0.9 })
  const ceiling = useSurface('granite_tile_04', [(DOOR_W + 0.6) / 2.4, len / 2.4], { color: '#9a9184', roughness: 0.9 })
  const floor = useSurface('granite_tile_04', [DOOR_W / 2.4, len / 2.4], { color: '#c9c0b3', roughness: 0.6 })
  return (
    <group>
      {[-1, 1].map(s => (
        <mesh key={s} material={walls} position={[s * (DOOR_W / 2 + 0.15), SILL + h / 2, mid]}><boxGeometry args={[0.3, h, len]} /></mesh>
      ))}
      <mesh material={ceiling} position={[0, DOOR_TOP + 0.15, mid]}><boxGeometry args={[DOOR_W + 0.6, 0.3, len]} /></mesh>
      <mesh material={floor} position={[0, SILL - 0.03, mid]}><boxGeometry args={[DOOR_W, 0.06, len]} /></mesh>
      {[[SILL, BASE_D / 2 + 0.55, 1.1], [0.6, BASE_D / 2 + 1.3, 0.4], [0.3, BASE_D / 2 + 1.7, 0.4]].map(([top, z, depth]) => (
        <mesh key={z} material={tread} position={[0, top / 2, z]}><boxGeometry args={[DOOR_W + 2.4, top, depth]} /></mesh>
      ))}
    </group>
  )
}

// The towers built from code. The Chola tower's ground storey stands 0.14 m in
// from the plinth's core on every side; the painted tower stands on the
// scan's own plinth, its walls where the scan's were. The passage is cut
// through either to the outside of its stone lining.
const CHOLA_PLINTH = { hw: CHOLA_BASE.x + 0.14, hd: BASE_D / 2 }
const CODE_DOOR = { halfW: DOOR_W / 2 + 0.3, top: DOOR_TOP + 0.3 }
const CODE_BUILT = {
  chola: { Tower: CholaTower, useMaterials: useCholaMaterials, plinth: CHOLA_PLINTH },
  painted: { Tower: PaintedTower, useMaterials: usePaintedMaterials, plinth: { hw: BASE_W / 2, hd: BASE_D / 2 } },
}
/** Half the width of the gate's plinth, where the planting round it begins (Outer3D). */
export const GATE_HALF_WIDTH = GOPURAM_STYLE === 'chola' ? CHOLA_PLINTH.hw : BASE_W / 2

function CodeGopuram({ rail, gate, tread, dark }) {
  const { Tower, useMaterials, plinth } = CODE_BUILT[GOPURAM_STYLE]
  const materials = useMaterials()
  return (
    <>
      <Plinth gate={gate} stone={materials.plinth} {...plinth} />
      <Tower detail={gate ? 2 : 1} door={CODE_DOOR} materials={materials} />
      {gate ? (
        <>
          <Passage tread={tread} />
          <TempleDoor rail={rail} position={[0, SILL, FRONT_Z - 0.06]} width={DOOR_W} height={DOOR_TOP - SILL} open={[1.66, 1.98]} />
        </>
      ) : (
        // distant towers: the doorway reads as a shadowed entrance
        <mesh material={dark} position={[0, (SILL + CODE_DOOR.top) / 2, 0]}>
          <boxGeometry args={[CODE_DOOR.halfW * 2 + 0.02, CODE_DOOR.top - SILL, BASE_D - 0.6]} />
        </mesh>
      )}
    </>
  )
}

export default function Gopuram3D({ rail, position = [0, 0, 0], scale = 1, gate = true }) {
  const tread = useSurface('rock_tile_floor', [0.5, 0.5], { color: '#d8d2c6', roughness: 0.9 })
  const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a221b', roughness: 1 }), [])
  if (GOPURAM_STYLE !== 'scan') {
    return (
      <group position={position} scale={scale}>
        <CodeGopuram rail={rail} gate={gate} tread={tread} dark={dark} />
      </group>
    )
  }
  return <ScanGopuram rail={rail} position={position} scale={scale} gate={gate} tread={tread} dark={dark} />
}

// The scanned tower on its plinth, the one shown by default.
function ScanGopuram({ rail, position, scale, gate, tread, dark }) {
  const stone = useSurface('rock_tile_floor', [0.34, 0.34], { color: '#ece8df', roughness: 0.9, side: THREE.DoubleSide })
  return (
    <group position={position} scale={scale}>
      <Plinth gate={gate} stone={stone} />
      <ScanTower />
      {gate ? (
        <>
          <Passage tread={tread} />
          <GoldPlaque />
          <TempleDoor rail={rail} position={[0, SILL, FRONT_Z - 0.06]} width={DOOR_W} height={DOOR_TOP - SILL} open={[1.66, 1.98]} />
        </>
      ) : (
        // distant towers: the open doorway reads as a shadowed entrance
        <mesh material={dark} position={[0, (PLINTH_H + DOOR_TOP) / 2, 0]}><boxGeometry args={[DOOR_W + 0.1, DOOR_TOP - PLINTH_H + 0.1, BASE_D - 1]} /></mesh>
      )}
    </group>
  )
}

