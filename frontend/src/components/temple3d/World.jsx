import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useTexture } from '@react-three/drei'
import { samplePose, sampleLight, framePlaque, frameStand, framePanel, span, plaquePan, PLAQUE_SHOW, PLAQUE_TEXT, PANEL, WORKSPACE_OPEN, WS_FAR, RAIL_END, DAYLIGHT, STAND_AT, STAND_END, BACK_IN_HALL } from './path'
import Gopuram3D from './Gopuram3D'
import Outer3D from './Outer3D'
import Hall3D from './Hall3D'
import { LIGHT_ASSETS } from './device'
import { sunShadow } from './sunShadow'

// radians the sky is tipped by in the courtyard (World's Rig)
const COURT_SKY_TILT = -0.4

function Rig({ rail, reduced, pointer, shadowSize, shadowEvery = 1 }) {
  const { camera, scene, size } = useThree()
  const pos = useMemo(() => new THREE.Vector3(), [])
  const look = useMemo(() => new THREE.Vector3(), [])
  const sun = useRef()
  const hemi = useRef()
  const sunDir = useMemo(() => new THREE.Vector3(), [])
  // the shadow frustum is centred between the gate and the arrival camera
  const target = useMemo(() => { const o = new THREE.Object3D(); o.position.set(0, 0, 14); return o }, [])
  useEffect(() => {
    const s = sun.current
    s.target = target
    Object.assign(s.shadow.camera, { left: -44, right: 44, top: 44, bottom: -44, near: 40, far: 240 })
    s.shadow.camera.updateProjectionMatrix()
    s.shadow.bias = -0.0004
    s.shadow.normalBias = 0.05
    s.shadow.radius = 3
  }, [target])
  // the shadow map's size follows the quality step (Stage3D); a new size
  // needs a new map, which is made at the next frame
  useEffect(() => {
    const s = sun.current
    s.castShadow = shadowSize > 0
    if (shadowSize > 0 && s.shadow.mapSize.x !== shadowSize) {
      s.shadow.mapSize.set(shadowSize, shadowSize)
      s.shadow.map?.dispose()
      s.shadow.map = null
    }
  }, [shadowSize])
  // The shadows are drawn again only when they can have changed: the sun has
  // moved (its height and its aim follow the walk), a door has swung or the
  // courtyard come into view (sunShadow), and twice a second or so besides,
  // for a model that has just arrived. The camera's own movement changes
  // nothing in them: out at the gate, where the sun stands still, a swipe
  // costs no shadow drawing at all. On the lowest steps a change is drawn
  // every few frames (the sun moves little in between).
  const frames = useRef(0)
  const drawnFrom = useMemo(() => new THREE.Vector3(Infinity, 0, 0), [])
  useEffect(() => {
    const sh = sun.current.shadow
    sh.autoUpdate = false
    sh.needsUpdate = true
  }, [shadowEvery, shadowSize])
  const redrawShadows = () => {
    const s = sun.current
    if (!s.castShadow) return
    frames.current++
    const moved = drawnFrom.distanceToSquared(s.position) > 1e-6 || sunShadow.stale || frames.current % 30 === 0
    if (moved && frames.current % shadowEvery === 0) {
      s.shadow.needsUpdate = true
      drawnFrom.copy(s.position)
      sunShadow.stale = false
    }
  }

  // the plaque's text keeps clear of the header, whose height changes with the
  // width and the language
  const [header, setHeader] = useState(72)
  useEffect(() => {
    const read = () => setHeader(document.querySelector('.site-header')?.offsetHeight ?? 72)
    read()
    window.addEventListener('site-header-resize', read)
    return () => window.removeEventListener('site-header-resize', read)
  }, [])
  // the manuscript is framed in the part of the screen its chapter's card
  // leaves free, so the card is measured (it changes with the language)
  const [card, setCard] = useState({})
  useEffect(() => {
    const el = document.querySelector('.tj-card--stand')
    if (!el) return
    const read = () => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el.parentElement)
      setCard({ left: Math.round(r.left), top: Math.round(window.innerHeight - el.offsetHeight - parseFloat(cs.paddingBottom || 0)) })
    }
    read()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(read) : null
    ro?.observe(el)
    window.addEventListener('resize', read)
    return () => { ro?.disconnect(); window.removeEventListener('resize', read) }
  }, [])
  useEffect(() => {
    scene.fog = new THREE.Fog('#e6c3a6', 70, 300)
    camera.fov = size.width / size.height < 0.8 ? 66 : 50
    camera.up.set(0, 1, 0)
    camera.updateProjectionMatrix()
    framePlaque(size.width, size.height, camera.fov, header)
    frameStand(size.width, size.height, camera.fov, header, card)
    framePanel(size.width, size.height, camera.fov)
  }, [scene, camera, size.width, size.height, header, card])

  const fwd = useMemo(() => new THREE.Vector3(), [])
  const right = useMemo(() => new THREE.Vector3(), [])

  useFrame((_, dt) => {
    // (a long gap, after the scene was paused or drawn slowly while still, is
    // taken as a short one: the camera eases on instead of jumping)
    const k = reduced ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 5)
    rail.smooth += (rail.target - rail.smooth) * k
    samplePose(rail.smooth, pos, look)
    if (!reduced) {
      // the pointer sways the camera sideways (in its own frame), hardly at all
      // while the visitor reads the plaque, and not at all as they come up to
      // the slab (whose field's edges must meet the screen's edges exactly)
      const r = rail.smooth
      const still = (1 - 0.92 * span(r, PLAQUE_SHOW[0], PLAQUE_SHOW[1]) * (1 - span(r, PLAQUE_SHOW[2], PLAQUE_SHOW[3])))
        * (1 - 0.85 * span(r, STAND_AT - 0.08, STAND_AT) * (1 - span(r, STAND_END, STAND_END + 0.08)))
        * (1 - span(r, WORKSPACE_OPEN[0], WORKSPACE_OPEN[1] - 0.04))
      fwd.subVectors(look, pos).normalize()
      right.crossVectors(fwd, camera.up).normalize()
      pos.addScaledVector(right, pointer.x * 0.25 * still)
      pos.y += pointer.y * 0.12 * still
    }
    camera.position.copy(pos)
    camera.lookAt(look)

    if (!sun.current || !hemi.current || !scene.fog) return
    // the sun's shadows are cast where the visitor is outdoors: round the gate
    // and its approach, then (once the hall's far doors are near) the courtyard
    // behind the hall. The shift happens inside the hall, where neither shows.
    target.position.z = rail.smooth > BACK_IN_HALL ? -56 : 14
    // At the gate the visitor looks up, into the deep blue overhead; in the
    // courtyard they look level at the wall, and the sky over it would be the
    // pale band above the horizon. So the sky is tipped there, to bring the
    // same deep blue down over the wall (the change made in the closed hall).
    scene.backgroundRotation.x = rail.smooth > BACK_IN_HALL ? COURT_SKY_TILT : 0
    const L = sampleLight(rail.smooth)
    const e = THREE.MathUtils.degToRad(L.elev)
    sunDir.set(Math.cos(e) * -0.78, Math.sin(e), Math.cos(e) * 0.62).normalize()
    sun.current.position.copy(sunDir).multiplyScalar(120).add(target.position)
    redrawShadows()
    sun.current.color.copy(L.sun)
    sun.current.intensity = L.sunI
    hemi.current.color.copy(L.sky)
    hemi.current.groundColor.copy(L.ground)
    hemi.current.intensity = L.hemiI
    scene.fog.color.copy(L.fog)
    scene.backgroundIntensity = L.bg
    scene.environmentIntensity = L.env
    scene.fog.near = L.near
    scene.fog.far = L.far
  })

  return (
    <>
      <hemisphereLight ref={hemi} />
      <directionalLight ref={sun} />
      <primitive object={target} />
    </>
  )
}

// The 2D CSS transform that lays a w × h box on the screen quadrilateral q
// (top-left, top-right, bottom-right, bottom-left): a projective map, so the
// box sits on the surface in true perspective.
function onQuad(w, h, q) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = [q[0].x, q[0].y, q[1].x, q[1].y, q[2].x, q[2].y, q[3].x, q[3].y]
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3
  const den = dx1 * dy2 - dx2 * dy1
  if (Math.abs(den) < 1e-9) return ''
  const g = (dx3 * dy2 - dx2 * dy3) / den
  const k = (dx1 * dy3 - dx3 * dy1) / den
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3
  const d = y1 - y0 + g * y1, e = y3 - y0 + k * y3
  return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`
}

// Ties page elements to places in the scene, every frame, after the camera has
// moved: the plaque's text onto the stone's face, and the workspace page onto
// the blank slab in the courtyard wall. Square on to the slab at the end of
// the rail the page's transform is exactly none: it is the page.
function Anchors({ rail, anchors }) {
  const { camera, size } = useThree()
  const pts = useMemo(() => [0, 1, 2, 3].map(() => new THREE.Vector3()), [])
  const v = useMemo(() => new THREE.Vector3(), [])
  const last = useRef({ size: '', tf: null, ws: null, pan: -1 })
  const toScreen = quad => {
    for (let i = 0; i < 4; i++) {
      v.copy(quad[i]).applyMatrix4(camera.matrixWorldInverse)
      if (v.z > -camera.near) return null // behind the camera
      pts[i].copy(quad[i]).project(camera)
      pts[i].set((pts[i].x + 1) / 2 * size.width, (1 - pts[i].y) / 2 * size.height, 0)
    }
    return pts
  }
  useFrame(() => {
    if (anchors.off) return // the page has gone on without the scene (TempleJourney)
    camera.updateMatrixWorld()
    const r = rail.smooth
    const L = last.current

    const plaque = anchors.plaque
    if (plaque) {
      const dims = `${PLAQUE_TEXT.w}x${PLAQUE_TEXT.h}x${PLAQUE_TEXT.wide}x${PLAQUE_TEXT.pan}`
      if (dims !== L.size) {
        L.size = dims
        plaque.style.width = `${PLAQUE_TEXT.w}px`
        plaque.style.height = `${PLAQUE_TEXT.h}px`
        plaque.dataset.painted = PLAQUE_TEXT.wide ? '1' : ''
        plaque.dataset.pan = PLAQUE_TEXT.pan ? '1' : ''
      }
      let tf = ''
      if (r > PLAQUE_SHOW[0] - 0.05 && r < PLAQUE_SHOW[3] + 0.03) {
        const q = toScreen(PLAQUE_TEXT.quad)
        if (q) tf = onQuad(PLAQUE_TEXT.w, PLAQUE_TEXT.h, q)
      }
      if (tf !== L.tf) {
        L.tf = tf
        plaque.style.visibility = tf ? 'visible' : 'hidden'
        if (tf) plaque.style.transform = tf
      }
      // read along its length: the panel in front of the visitor is lit, the
      // others dimmed (temple3d.css)
      if (tf && PLAQUE_TEXT.pan) {
        const s = Math.round(plaquePan(r) * 500) / 500
        if (s !== L.pan) { L.pan = s; plaque.style.setProperty('--plq-pan', String(s)) }
      }
    }

    const ws = anchors.door
    if (ws) {
      // on a tall screen it is not laid on the slab: it is there, flat and
      // whole, under the daylight the visitor steps out into (temple3d.css)
      const light = PANEL.light ? '1' : ''
      if (ws.dataset.light !== light) ws.dataset.light = light
      let tf = ''
      if (r >= RAIL_END - 0.006 || (PANEL.light && r >= DAYLIGHT[1])) tf = 'none'
      else if (!PANEL.light && r > WS_FAR[0] - 0.01) {
        const q = toScreen(PANEL.quad)
        if (q) tf = onQuad(ws.clientWidth || size.width, ws.clientHeight || size.height, q)
      }
      if (tf !== L.ws) {
        L.ws = tf
        ws.style.visibility = tf ? 'visible' : 'hidden'
        if (tf) ws.style.transform = tf
      }
    }
  })
  return null
}

// Real sky: Poly Haven "Kloofendal 48d Partly Cloudy (Pure Sky)", CC0. The one
// image is both the visible sky and, prefiltered, the light reflected by surfaces.
const base = import.meta.env.BASE_URL
// Marked as an sRGB sky in useTexture's onLoad, which runs before drei sends
// the texture to the GPU. Set any later and the first upload reads the colours
// as linear: the sky comes out pale on a fresh load and deep blue only after a
// remount (when the cached texture already carries the setting).
const asSky = t => {
  t.mapping = THREE.EquirectangularReflectionMapping
  t.colorSpace = THREE.SRGBColorSpace
}
function Environment() {
  const { gl, scene } = useThree()
  const sky = useTexture(`${base}hdri/${LIGHT_ASSETS ? 'sky_2k' : 'sky_4k'}.jpg?v=7`, asSky)
  useEffect(() => {
    // The light the surfaces take from the sky is worked out from the image's
    // stored values read as they are (linear), the light the stone, lamps and
    // exposure were set under. Read as the sRGB colours they are, they light
    // the temple a fifth darker and bluer. This copy is needed only while the
    // light is worked out, and is let go of straight after.
    const light = new THREE.Texture(sky.image)
    light.mapping = THREE.EquirectangularReflectionMapping
    light.needsUpdate = true
    const pmrem = new THREE.PMREMGenerator(gl)
    const env = pmrem.fromEquirectangular(light).texture
    light.dispose()
    scene.environment = env
    scene.background = sky
    // turned so the sun's halo sits behind the visitor, not behind the title
    // (and tilted, about the view's level axis, in the courtyard: Rig)
    scene.backgroundRotation.set(0, 1.9 + Math.PI, 0, 'YXZ')
    scene.environmentRotation.set(0, 1.9, 0)
    return () => { env.dispose(); pmrem.dispose() }
  }, [gl, scene, sky])
  return null
}

// Everything outside the hall casts and receives sun shadows, except objects
// marked userData.noShadow (petals, sparkles, the kolam).
function Outdoors({ children }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.traverse(o => {
      if (!o.isMesh || o.userData.noShadow) return
      o.castShadow = true
      o.receiveShadow = true
    })
  }, [])
  return <group ref={ref}>{children}</group>
}

// Once the hall and the courtyard have loaded (the camera still out in the sky),
// their shaders are compiled, in parallel where the browser can, and their
// textures sent to the GPU a few each frame: nothing is left to stall a frame
// the first time the visitor walks into them.
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'emissiveMap', 'bumpMap']
function WarmUp() {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    let alive = true, id = 0
    const textures = new Set()
    scene.traverse(o => {
      for (const m of [o.material].flat()) for (const k of MAPS) if (m?.[k]?.isTexture && m[k].image) textures.add(m[k])
    })
    const list = [...textures]
    const upload = () => {
      if (!alive) return
      for (let i = 0; i < 2 && list.length; i++) gl.initTexture(list.shift())
      if (list.length) id = requestAnimationFrame(upload)
    }
    Promise.resolve()
      .then(() => (gl.compileAsync ? gl.compileAsync(scene, camera) : gl.compile(scene, camera)))
      .catch(() => {})
      .then(() => { if (alive) id = requestAnimationFrame(upload) })
    return () => { alive = false; cancelAnimationFrame(id) }
  }, [gl, scene, camera])
  return null
}

// The first view needs only the gopuram and its approach. The hall (not seen
// until the doors open) and the trees behind the wall load once it is showing.
export default function World({ rail, reduced, pointer, shadowSize, shadowEvery, onReady, anchors, lang }) {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    onReady?.()
    const id = setTimeout(() => setSettled(true), 400)
    return () => clearTimeout(id)
  }, [onReady])
  return (
    <>
      <Environment />
      <Rig rail={rail} reduced={reduced} pointer={pointer} shadowSize={shadowSize} shadowEvery={shadowEvery} />
      {anchors && <Anchors rail={rail} anchors={anchors} />}
      <Outdoors>
        <Gopuram3D rail={rail} />
        <Outer3D rail={rail} reduced={reduced} settled={settled} />
      </Outdoors>
      {settled && <Suspense fallback={null}><Hall3D rail={rail} lang={lang} lite={LIGHT_ASSETS} /><WarmUp /></Suspense>}
    </>
  )
}
