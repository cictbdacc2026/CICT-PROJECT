import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useGenerated, tileRepeat } from './materials'
import { makeCanvas, canvasTexture, jaaliTexture, beamTexture, graniteSpeckle } from './canvasArt'
import { mouldedBlock } from './mouldings'
import { PLACES, span, sampleLight, DOORS_OPEN, panMode } from './path'
import { ModelInstances, MODEL, boxUV } from './models'
import TempleDoor from './Door'
import { drawPlaque, plaqueFontsReady } from './plaqueArt'
import { agedBrass } from './lamp'
import PalmLeafStand from './PalmLeafStand'
import Courtyard from './Courtyard'
import { HangingLamps, CeilingLotus, DustMotes } from './HallDetail'
import { LIGHT_ASSETS, LITE, START_RATIO, aniso } from './device'

// Pillared mandapam: z = -5 … -50, side walls at x = ±6.5, roof at 5.4 m.
const Z0 = -5, Z1 = -50, HALF_W = 6.5, ROOF = 5.4
const PILLAR_Z = Array.from({ length: 11 }, (_, k) => -8 - k * 4)
const PILLAR_X = [-3.2, 3.2]

// A box with UVs in world metres (the geometry is built where it stands), so
// the stone's courses and grain run on unbroken from one piece to the next.
export function worldBox(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed()
  boxUV(g)
  return g
}

// Scanned carved pillars (Zenodo 10272130, CC BY 4.0), about 5.1 m tall, each a
// single shaft of granite with the slight polish of centuries of hands.
const PILLAR_SCALE = 1.92
function Pillars({ material: mat }) {
  const items = useMemo(() => PILLAR_Z.flatMap(z => PILLAR_X.map(x => ({
    position: [x, 0, z], rotationY: x < 0 ? Math.PI / 2 : -Math.PI / 2, scale: PILLAR_SCALE,
  }))), [])
  return <ModelInstances url={MODEL.pillar} items={items} material={mat} projectUV />
}

// A moulded granite plinth runs along the foot of both side walls.
const HALL_PLINTH = [[0, 0.2], [0.16, 0.2], [0.16, 0.12], [0.3, 0.12], [0.34, 0.18], [0.42, 0.21], [0.5, 0.18], [0.54, 0.12], [0.54, 0.05], [0.82, 0.05], [0.82, 0.14], [0.9, 0.14], [0.9, 0]]
function WallPlinths({ material }) {
  const geo = useMemo(() => mouldedBlock(HALL_PLINTH, 0.3, (Z0 - Z1) / 2), [])
  const mid = (Z0 + Z1) / 2
  return [-1, 1].map(s => <mesh key={s} geometry={geo} material={material} position={[s * (HALF_W + 0.3), 0, mid]} />)
}

// The notice board the visitor stops at: a slab of polished black granite, its
// words (how to get a good reading) cut and gilded, set into the wall in a
// moulded frame of the hall's own granite, under a cornice and on a sill borne
// by two corbels, in the bay between two pillars. The words are painted on its
// face (plaqueArt.js), so they can be read as the visitor walks up. The gilding
// glows faintly, as if a lamp were trained on the slab; the black stone does
// not, so it stays a deep, polished black.
const SLAB = [4.4, 2.0], SLAB_D = 0.14
// the frame around the slab, in the wall's own frame: x along the wall (screen
// right), y up from the slab's middle, z out of the wall
function slabFrameGeometry() {
  const [w, h] = SLAB, hw = w / 2, hh = h / 2
  const box = (bw, bh, bd, x, y, z) => {
    const g = new THREE.BoxGeometry(bw, bh, bd).translate(x, y, z + bd / 2).toNonIndexed()
    boxUV(g)
    return g
  }
  const F = 0.2, S = 0.05 // the frame's width, and the step inside it
  return mergeGeometries([
    // a stepped frame: the outer band stands 0.08 proud of the slab, a narrow
    // step between them
    box(w + 2 * F + 2 * S, F, 0.22, 0, hh + S + F / 2, 0),
    box(w + 2 * F + 2 * S, F, 0.22, 0, -hh - S - F / 2, 0),
    box(F, h + 2 * S, 0.22, -hw - S - F / 2, 0, 0),
    box(F, h + 2 * S, 0.22, hw + S + F / 2, 0, 0),
    box(w + 2 * S, S, 0.18, 0, hh + S / 2, 0),
    box(w + 2 * S, S, 0.18, 0, -hh - S / 2, 0),
    box(S, h, 0.18, -hw - S / 2, 0, 0),
    box(S, h, 0.18, hw + S / 2, 0, 0),
    // the cornice: a fillet and a projecting crown
    box(w + 0.62, 0.07, 0.27, 0, hh + S + F + 0.035, 0),
    box(w + 0.76, 0.11, 0.33, 0, hh + S + F + 0.125, 0),
    box(w + 0.6, 0.05, 0.25, 0, hh + S + F + 0.205, 0),
    // the sill and the two corbels under it
    box(w + 0.66, 0.1, 0.3, 0, -hh - S - F - 0.05, 0),
    box(0.24, 0.24, 0.24, -hw + 0.3, -hh - S - F - 0.22, 0),
    box(0.24, 0.24, 0.24, hw - 0.3, -hh - S - F - 0.22, 0),
    box(0.3, 0.05, 0.27, -hw + 0.3, -hh - S - F - 0.125, 0),
    box(0.3, 0.05, 0.27, hw - 0.3, -hh - S - F - 0.125, 0),
  ])
}
function ReadingSlab({ lang, frame }) {
  const { size } = useThree()
  const hi = !LIGHT_ASSETS && size.width * Math.max(Math.min(2, window.devicePixelRatio || 1), START_RATIO) >= 1400
  const canvas = useMemo(() => makeCanvas(hi ? 3072 : 2048, hi ? 1396 : 931), [hi])
  // on a narrow screen the words are set in panels, to be read along the slab
  const pan = panMode(size.width, size.height)
  const tex = useMemo(() => {
    const t = canvasTexture(canvas)
    t.anisotropy = aniso(8)
    return t
  }, [canvas])
  useEffect(() => {
    let alive = true, queued = 0
    const draw = () => {
      if (!alive) return
      drawPlaque(canvas, lang, pan)
      tex.needsUpdate = true
    }
    // repaint once fonts arrive (a face that loads late would otherwise stay in a fallback font)
    const later = () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(draw) }
    draw()
    plaqueFontsReady().then(later)
    document.fonts?.addEventListener?.('loadingdone', later)
    return () => { alive = false; cancelAnimationFrame(queued); document.fonts?.removeEventListener?.('loadingdone', later) }
  }, [canvas, tex, lang, pan])
  useEffect(() => () => tex.dispose(), [tex])
  // the slab's edges: the same black stone
  const black = useMemo(() => {
    const map = graniteSpeckle().clone()
    map.repeat.set(3, 1.4)
    map.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map, color: '#3a3633', roughness: 0.32, envMapIntensity: 0.6 })
  }, [])
  const frameGeo = useMemo(slabFrameGeometry, [])
  useEffect(() => () => { black.dispose(); frameGeo.dispose() }, [black, frameGeo])
  const p = PLACES.readingSlab
  // the wall's face is at x = HALF_W; in the group, z runs out of the wall
  return (
    <group position={[HALF_W, p.y, p.z]} rotation={[0, -Math.PI / 2, 0]}>
      <mesh material={black} position={[0, 0, SLAB_D / 2]}>
        <boxGeometry args={[SLAB[0], SLAB[1], SLAB_D]} />
      </mesh>
      <mesh position={[0, 0, SLAB_D + 0.006]}>
        <planeGeometry args={SLAB} />
        <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.34} roughness={0.3} envMapIntensity={0.55} />
      </mesh>
      <mesh geometry={frameGeo} material={frame} />
    </group>
  )
}

function LightShafts({ rail }) {
  const jaali = useMemo(jaaliTexture, [])
  const beam = useMemo(beamTexture, [])
  const beamMat = useMemo(() => new THREE.MeshBasicMaterial({
    map: beam, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0.5, fog: false,
  }), [beam])
  useFrame(() => { beamMat.opacity = 0.42 * sampleLight(rail.smooth).glow })
  const zs = PILLAR_Z.slice(0, 10).map(z => z - 2)
  return (
    <group>
      {zs.map(z => (
        <group key={z}>
          <mesh position={[-HALF_W + 0.02, 3.9, z]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[0.7, 1.2]} />
            <meshBasicMaterial color="#fff1d0" alphaMap={jaali} transparent toneMapped={false} />
          </mesh>
          <mesh material={beamMat} position={[-4.4, 2.2, z]} rotation={[0, 0, -0.62]}>
            <planeGeometry args={[0.9, 5.2]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

// The wall at the end of the hall. Its doors open onto the courtyard behind
// it, in daylight, and the inscribed wall across it, whose blank middle panel
// becomes the workspace (Courtyard.jsx). A plain pair of panelled doors, with
// no garland over them: the way out to the courtyard, not a shrine.
const DOOR_W = 3, DOOR_H = 4.2
const OPEN = DOORS_OPEN

function spillTexture() {
  const c = makeCanvas(128, 256)
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, 'rgba(255,246,228,0.85)'); grad.addColorStop(1, 'rgba(255,238,212,0)')
  g.fillStyle = grad
  g.beginPath(); g.moveTo(34, 0); g.lineTo(94, 0); g.lineTo(128, 256); g.lineTo(0, 256); g.closePath(); g.fill()
  return canvasTexture(c)
}

function EndWall({ rail, wall }) {
  const spillMap = useMemo(spillTexture, [])
  const spill = useRef()
  // the day outside falls through the open doors on to the hall's floor
  useFrame(() => { spill.current.opacity = span(rail.smooth, OPEN[0], OPEN[1]) * 0.5 })
  const side = (HALF_W * 2 - DOOR_W) / 2
  const z = PLACES.sanctum.z
  // the wall either side of the doorway and over it, one geometry in world UVs
  const geo = useMemo(() => mergeGeometries([
    worldBox(side, ROOF, 0.8, -(DOOR_W / 2 + side / 2), ROOF / 2, z - 0.4),
    worldBox(side, ROOF, 0.8, DOOR_W / 2 + side / 2, ROOF / 2, z - 0.4),
    worldBox(DOOR_W, ROOF - DOOR_H, 0.8, 0, (ROOF + DOOR_H) / 2, z - 0.4),
  ]), [side, z])
  return (
    <group>
      <mesh geometry={geo} material={wall} />
      <Courtyard rail={rail} />
      <group position={[0, 0, z]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 3.6]}>
          <planeGeometry args={[DOOR_W * 1.9, 7.2]} />
          <meshBasicMaterial ref={spill} map={spillMap} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </mesh>
        <TempleDoor rail={rail} position={[0, 0, 0.02]} width={DOOR_W} height={DOOR_H} open={OPEN} garland={false} indoor />
      </group>
    </group>
  )
}

// Engaged pilasters on the side walls, one opposite each pillar, and a
// cornice of two projecting bands along the top of the walls.
function WallDetail({ material }) {
  const geo = useMemo(() => {
    const parts = []
    const slab = PLACES.readingSlab
    for (const sx of [-1, 1]) {
      for (const z of PILLAR_Z) {
        // none behind the notice board
        if (sx > 0 && Math.abs(z - slab.z) < 2.6) continue
        parts.push(worldBox(0.12, ROOF - 1.55, 0.46, sx * (HALF_W - 0.06), 0.9 + (ROOF - 1.55) / 2, z))
        parts.push(worldBox(0.2, 0.12, 0.6, sx * (HALF_W - 0.1), ROOF - 0.71, z))
      }
      parts.push(worldBox(0.34, 0.2, Z0 - Z1, sx * (HALF_W - 0.17), ROOF - 0.55, (Z0 + Z1) / 2))
      parts.push(worldBox(0.2, 0.08, Z0 - Z1, sx * (HALF_W - 0.1), ROOF - 0.69, (Z0 + Z1) / 2))
    }
    return mergeGeometries(parts)
  }, [])
  return <mesh geometry={geo} material={material} />
}

// hanging lamps in the bays beside the aisle, and the medallions over it
const LAMP_Z = LITE ? [-10, -26, -42] : [-10, -18, -26, -34, -42]
const LAMPS = LAMP_Z.flatMap(z => [[-1.9, 3.15, z], [1.9, 3.15, z]])
const MEDALLIONS = PILLAR_Z.slice(0, 10).map(z => [0, z - 2])
const SHAFTS = PILLAR_Z.slice(0, 10).map(z => [-4.4, 2.2, z - 2, -0.62, 4.6, 0.7])

export default function Hall3D({ rail, lang, lite }) {
  // granite throughout: dressed ashlar walls in courses, a floor of large
  // slabs polished by feet and oil, a slab ceiling darkened by lamp smoke on
  // stone beams, and the pillars' own fine-grained granite
  const len = Z0 - Z1
  const mid = (Z0 + Z1) / 2
  const floor = useGenerated('slabs', tileRepeat('slabs', HALF_W * 2, len), { color: '#dccab6', envMapIntensity: 0.28 })
  const wall = useGenerated('ashlar', tileRepeat('ashlar', len, ROOF), { color: '#d9ccbc' })
  const worldWall = useGenerated('ashlar', [0.25, 0.25], { color: '#d9ccbc' })
  const roof = useGenerated('slabs', tileRepeat('slabs', HALF_W * 2 + 1, len), { color: '#a2948a', roughnessMap: null, roughness: 0.95, envMapIntensity: 0.3 })
  const granite = useGenerated('granite', [1, 1], { color: '#cdbdac', roughness: 0.6, envMapIntensity: 0.35 })
  const pillarStone = useGenerated('granite', [1.8, 1.8], { color: '#cbb8a3', roughness: 0.55, envMapIntensity: 0.3 })
  // the notice slab's frame: a paler, finer-dressed granite, so it stands
  // clear of the wall
  const slabFrame = useGenerated('granite', [2.4, 2.4], { color: '#f4eadc', roughness: 0.42, envMapIntensity: 0.45 })
  const beamGeo = useMemo(() => mergeGeometries(PILLAR_Z.map(z => worldBox(HALF_W * 2, 0.35, 0.7, 0, ROOF - 0.15, z))), [])

  return (
    <group>
      <mesh material={floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, mid]}><planeGeometry args={[HALF_W * 2, len]} /></mesh>
      <mesh material={roof} position={[0, ROOF + 0.25, mid]}><boxGeometry args={[HALF_W * 2 + 1, 0.5, len]} /></mesh>
      <mesh geometry={beamGeo} material={granite} />
      <mesh material={wall} position={[-HALF_W - 0.3, ROOF / 2, mid]}><boxGeometry args={[0.6, ROOF, len]} /></mesh>
      <mesh material={wall} position={[HALF_W + 0.3, ROOF / 2, mid]}><boxGeometry args={[0.6, ROOF, len]} /></mesh>
      <WallDetail material={granite} />
      <EndWall rail={rail} wall={worldWall} />
      <Pillars material={pillarStone} />
      <WallPlinths material={granite} />
      <ReadingSlab lang={lang} frame={slabFrame} />
      <PalmLeafStand rail={rail} lite={lite} />
      <LightShafts rail={rail} />
      <HangingLamps positions={LAMPS} ceiling={ROOF} brass={agedBrass} rail={rail} />
      <CeilingLotus positions={MEDALLIONS} y={ROOF - 0.003} stone={granite} />
      {!LITE && <DustMotes shafts={SHAFTS} rail={rail} />}
    </group>
  )
}
