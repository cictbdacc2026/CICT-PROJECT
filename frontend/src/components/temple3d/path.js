import * as THREE from 'three'
import { ARRIVAL, STAND_AT, STAND_END, PLAQUE_AT, PLAQUE_END, DOORS_OPEN, OUT_DOOR, AT_WALL, RAIL_END, PLAQUE_PANELS, panMode, plaquePan } from './rail'

// The camera, the light and the places along the rail (rail.js has its
// landmarks). Down through the gate, past the palm-leaf manuscript on its stand
// just inside, along the hall to a plaque that says how to get a good reading;
// then on to the doors at its end, which open onto the courtyard behind the
// hall; the workspace is the blank middle panel of the inscribed wall across it
// (on a tall screen, the daylight the visitor steps out into: rail.js, DAYLIGHT).
export * from './rail'

// Layout (metres): gopuram base spans z ∈ [-5, 5] with steps to z = 6.6;
// the kolam lies at z = 11.6 on the tiled forecourt; the pillared hall runs
// z = -5 … -50 and ends in a wall whose doors open onto the courtyard; the
// inscribed enclosure wall stands across it, its face at z = -61 (Courtyard.jsx).
export const PLACES = {
  kolam: new THREE.Vector3(0, 0.01, 11.6),
  // in the bay between the pillars at z = −28 and −32, so no column stands in front of it
  readingSlab: new THREE.Vector3(6.4, 2.5, -30),
  sanctum: new THREE.Vector3(0, 0, -49.6),
}

// The manuscript stand: a teak lectern on the hall's floor, on the left
// between the aisle and the pillars, turned towards the way in. Its top board
// leans towards the visitor and the manuscript lies on it. In the board's own
// frame (`boardMatrix`) x runs along the leaves, y is up off the board and +z
// is towards the visitor, down the slope.
export const STAND = {
  pos: new THREE.Vector3(-2.05, 0, -14.1),
  yaw: 0.92,
  top: 1.18, // height of the board's pivot above the floor
  tilt: THREE.MathUtils.degToRad(24),
  board: { w: 0.86, d: 0.52, t: 0.032 },
  centre: new THREE.Vector3(-0.01, 0.04, -0.03), // the open manuscript's middle, on the board
}
export const boardMatrix = new THREE.Matrix4()
  .makeTranslation(STAND.pos.x, STAND.pos.y, STAND.pos.z)
  .multiply(new THREE.Matrix4().makeRotationY(STAND.yaw))
  .multiply(new THREE.Matrix4().makeTranslation(0, STAND.top, 0))
  .multiply(new THREE.Matrix4().makeRotationX(STAND.tilt))

// [rail, camera position, look target]
const KEYS = [
  [0.0, [0, 2.4, 46], [0, 92, -12]], // looking up into the sky
  [ARRIVAL.skyHold, [0, 2.4, 46], [0, 88, -12]],
  // eye level 41 m out: crown at a quarter of the frame, wall top at four fifths
  [ARRIVAL.revealed, [0, 2.4, 41], [0, 15, 0]],
  [0.62, [0, 2.5, 35], [0, 14.5, 0]],
  [0.9, [0, 2.7, 26], [0, 7.5, 0]],
  [1.08, [0, 2.6, 20], [0, 2.5, 4]], // the gate, lions and banana plants
  [1.4, [0, 8.6, 16.2], [0, 0, 11.6]], // looking down on the kolam
  [1.62, [0, 8.6, 16.2], [0, 0, 11.6]],
  [1.98, [0, 2.7, 6.6], [0, 2.4, -10]],
  [2.14, [0, 2.4, -7], [0, 2.2, -22]], // through the passage into the hall
  // over to the manuscript on its stand and down to it (frameStand() sets both)
  [STAND_AT, [-1.05, 1.85, -13.3], [-2.05, 1.23, -14.1]],
  [STAND_END, [-1.08, 1.83, -13.35], [-2.05, 1.23, -14.1]],
  // back into the aisle and on along the hall
  [2.68, [0.15, 2.2, -17.6], [0.25, 2.1, -34]],
  [2.9, [0, 2.1, -21], [0, 2, -40]],
  // into the middle of the bay, then straight up to the plaque between its pillars
  [3.15, [0.6, 2.35, -29.3], [6.4, 2.3, -30]],
  // square on to the plaque, reading distance (framePlaque() sets both)
  [PLAQUE_AT, [3.0, 2.5, -30], [6.36, 2.5, -30]],
  [PLAQUE_END, [3.1, 2.5, -30], [6.36, 2.5, -30]],
  // stepping back out into the hall and turning to its far end
  [3.98, [0.6, 2.3, -30.3], [0.9, 2.3, -42]],
  [4.3, [0.2, 2.2, -37.6], [0, 2.3, -50]],
  // before the doors while they open, eyes going on to the wall beyond
  [DOORS_OPEN[0], [0, 2.2, -40.6], [0, 2.0, -50]],
  [DOORS_OPEN[1], [0, 2.1, -42.4], [0, 2.24, -61]],
  // out through the doorway and straight across the courtyard to the wall's
  // middle panel, square on (framePanel() sets these). These keys are one
  // walk: a single curve through them, eased only at its two ends (RUN)
  [OUT_DOOR, [0, 2.06, -50.8], [0, 2.24, -61]],
  [AT_WALL, [0, 2.24, -56], [0, 2.24, -61]],
  [RAIL_END, [0, 2.24, -58.6], [0, 2.24, -61]],
]
const keys = KEYS.map(([r, p, l]) => ({ r, p: new THREE.Vector3(...p), l: new THREE.Vector3(...l) }))

const smooth = t => t * t * (3 - 2 * t)

// The walk out to the wall, from the open doors to its middle panel: one
// curve, so the camera does not stop at each key on the way
const RUN = { from: DOORS_OPEN[1], pos: null, look: null }
function buildRun() {
  const ks = keys.filter(k => k.r >= RUN.from)
  RUN.pos = new THREE.CatmullRomCurve3(ks.map(k => k.p.clone()), false, 'centripetal')
  RUN.look = new THREE.CatmullRomCurve3(ks.map(k => k.l.clone()), false, 'centripetal')
}
buildRun()

// ── The plaque ───────────────────────────────────────────────────────────
// The notice board's face (x = 6.36, facing −x; screen right is +z). The
// camera stands square on to it at a distance chosen for the screen's shape.
// On a wide screen the whole plaque is in view and its painted face is what
// is read (the page copy stays invisible over it, for screen readers only).
// On a narrow one (rail.js: panMode) the slab fills the height under the
// header and runs past the sides, and is read along its length: its words
// are set in five panels side by side, and the camera steps from one to the
// next as the visitor scrolls (PAN, plaquePan), the page copy laid over the
// whole face, crisp, in the same panels. framePlaque() places the camera and
// lays out the copy: the part of the face it covers, as a quad on the stone
// (PLAQUE_TEXT.quad), and its size in pixels there (w, h).
const STONE = { x: 6.36, y: 2.5, z: -30, halfW: 2.2, halfH: 1.0, border: 0.09 }
// the gilded inlay round the words (plaqueArt.js: 0.056 of the face's height)
const INLAY = 0.112
// how much of the slab's frame shows beyond its end at the first and last panel
const FRAME_SHOWN = 0.14
export const PLAQUE_TEXT = {
  w: 0, h: 0, wide: false, pan: false,
  quad: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
}
// the camera's height and distance off the face, and where along the slab it
// stands for each panel (z)
const PAN = { on: false, x: 0, y: 0, stops: [] }
export function framePlaque(W, H, fovDeg, top = 72) {
  const tv = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)
  const th = tv * (W / H)
  const pan = panMode(W, H)
  PLAQUE_TEXT.wide = !pan
  PLAQUE_TEXT.pan = pan
  // the slab is framed in the band under the header, so the header stays over
  // the wall above it, never over the slab's words
  const band = H - top - 16
  const panelW = (2 * STONE.halfW - 2 * INLAY) / PLAQUE_PANELS
  // wide: with room either side for the slab's frame and cornice. Narrow: the
  // slab fills the band, and a panel is never wider than the screen
  const d = pan
    ? Math.max(STONE.halfH * H / (0.95 * band * tv), panelW * H / (0.94 * W * 2 * tv))
    : Math.max(STONE.halfW / (0.84 * th), STONE.halfH / (0.76 * tv), STONE.halfH * H / (0.9 * band * tv))
  const ppm = H / (2 * d * tv) // pixels per metre on the face, at PLAQUE_AT
  const yc = top + 8 + band / 2 // the board's centre on screen
  const dy = (yc - H / 2) / ppm // the camera stands this much higher, looking level
  const [a, b] = keys.filter(k => k.r === PLAQUE_AT || k.r === PLAQUE_END)
  const [q0, q1, q2, q3] = PLAQUE_TEXT.quad
  PAN.on = pan
  if (pan) {
    // Each panel in the middle of the screen, except that at the two ends the
    // view goes on to show the end of the slab and its frame, so that it is
    // seen to begin and to end there (the panel itself a little off centre)
    const half = W / ppm / 2
    const zL = STONE.z - STONE.halfW, zR = STONE.z + STONE.halfW
    const first = zL - FRAME_SHOWN + half, last = zR + FRAME_SHOWN - half
    PAN.stops = Array.from({ length: PLAQUE_PANELS }, (_, k) => {
      if (first >= last) return STONE.z
      const mid = zL + INLAY + (k + 0.5) * panelW
      return k === 0 ? first : k === PLAQUE_PANELS - 1 ? last : THREE.MathUtils.clamp(mid, first, last)
    })
    PAN.x = STONE.x - d
    PAN.y = STONE.y + dy
    a.p.set(PAN.x, PAN.y, PAN.stops[0]); a.l.set(STONE.x, PAN.y, PAN.stops[0])
    b.p.set(PAN.x, PAN.y, PAN.stops[PLAQUE_PANELS - 1]); b.l.set(STONE.x, PAN.y, PAN.stops[PLAQUE_PANELS - 1])
    // the copy covers the whole face, a hair inside its edge, and draws its
    // own inlay (in the same place as the painted one)
    const e = 0.012, x = STONE.x - 0.004
    q0.set(x, STONE.y + STONE.halfH - e, zL + e); q1.set(x, STONE.y + STONE.halfH - e, zR - e)
    q2.set(x, STONE.y - STONE.halfH + e, zR - e); q3.set(x, STONE.y - STONE.halfH + e, zL + e)
    PLAQUE_TEXT.w = Math.round(2 * (STONE.halfW - e) * ppm)
    PLAQUE_TEXT.h = Math.round(2 * (STONE.halfH - e) * ppm)
    return
  }
  a.p.set(STONE.x - d, STONE.y + dy, STONE.z); a.l.set(STONE.x, STONE.y + dy, STONE.z)
  b.p.set(STONE.x - d * 0.97, STONE.y + dy, STONE.z); b.l.set(STONE.x, STONE.y + dy, STONE.z)
  // inside the painted inlay
  const inset = STONE.border * ppm
  const L = W / 2 - STONE.halfW * ppm + inset, R = W / 2 + STONE.halfW * ppm - inset
  const T = yc - STONE.halfH * ppm + inset, B = yc + STONE.halfH * ppm - inset
  PLAQUE_TEXT.w = Math.round(R - L)
  PLAQUE_TEXT.h = Math.round(B - T)
  const onFace = (v, x, y) => v.set(STONE.x - 0.004, STONE.y + dy + (H / 2 - y) / ppm, STONE.z + (x - W / 2) / ppm)
  onFace(q0, L, T); onFace(q1, R, T); onFace(q2, R, B); onFace(q3, L, B)
}

// ── The manuscript stand ─────────────────────────────────────────────────
// The camera comes up to the stand as a visitor would, at a standing eye's
// height and a step away, square on to it, and sets it in the part of the
// screen the chapter's card leaves free: beside the card on a wide screen,
// above it on a tall one. `card` is the card's left edge (wide) or top edge
// (tall), in pixels; the open manuscript on its cloth spans about SPREAD
// metres on screen (on a phone it fills the width, the board's edges just
// beyond the screen's), and the lectern below it shows too.
const SPREAD = { w: 0.72, h: 0.52 }
const UP = new THREE.Vector3(0, 1, 0)
const _m = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _d = new THREE.Vector3()
export function frameStand(W, H, fovDeg, top = 72, card = {}) {
  const tv = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)
  const th = tv * (W / H)
  const wide = W > 900 || W / H >= 1
  let cx, cy, ppm
  if (wide) {
    const free = Math.max((card.left ?? W * 0.58) - 24, W * 0.36)
    cx = free / 2 + Math.min(free * 0.04, 24)
    cy = top + (H - top) * 0.46
    ppm = Math.min(0.62 * free / SPREAD.w, 0.5 * (H - top) / SPREAD.h)
  } else {
    const free = Math.max((card.top ?? H * 0.56) - top - 12, H * 0.24)
    cx = W / 2
    cy = top + 6 + free * 0.43
    ppm = Math.min(1.0 * W / SPREAD.w, 0.7 * free / SPREAD.h)
  }
  const d = THREE.MathUtils.clamp(H / (2 * tv * ppm), 1.1, 3.2)
  const nx = (2 * cx) / W - 1, ny = 1 - (2 * cy) / H
  _m.copy(STAND.centre).applyMatrix4(boardMatrix)
  // a standing reader looking down on the board; on a tall screen leaning
  // over it, so that the board, not the floor beyond, fills the screen
  const e = THREE.MathUtils.degToRad(wide ? 30 : 48)
  const k = keys.filter(q => q.r === STAND_AT || q.r === STAND_END)
  k.forEach((key, i) => {
    const dist = d * (i ? 0.93 : 1) // a half step closer while it opens
    key.p.set(Math.sin(STAND.yaw) * Math.cos(e), Math.sin(e), Math.cos(STAND.yaw) * Math.cos(e)).multiplyScalar(dist).add(_m)
    // aim off the manuscript so that it lands at (nx, ny) on screen
    _d.subVectors(_m, key.p).normalize()
    _f.copy(_d)
    for (let it = 0; it < 4; it++) {
      _r.crossVectors(_f, UP).normalize()
      _u.crossVectors(_r, _f)
      const a = nx * th, b = ny * tv
      _f.copy(_d).multiplyScalar(Math.sqrt(1 + a * a + b * b)).addScaledVector(_r, -a).addScaledVector(_u, -b).normalize()
    }
    key.l.copy(key.p).addScaledVector(_f, dist)
  })
}

// ── The wall and its blank panel ─────────────────────────────────────────
// The enclosure wall across the courtyard: its face at WALL.z, a moulded
// plinth up to WALL.plinth, then the face with its panels up to the carved
// frieze at WALL.frieze, and the cornice and parapet over it. Every panel's
// field is FIELD_H high, centred at WALL.cy.
export const WALL = { z: -61, plinth: 0.78, frieze: 3.72, cy: 2.24, fieldH: 2.32 }
// The middle panel's field is a fresh slab, dressed smooth and still blank.
// The page goes on it in the screen's shape (PANEL.w × PANEL.h, as wide as the
// screen's aspect makes it, never wider than the wall leaves room for), so the
// camera, square on to it at the right distance, sees exactly that rectangle
// and nothing else: there the workspace page lies on it with no distortion at
// all, and becomes the page. The field is that rectangle with a margin.
export const PANEL = {
  h: 2.2,
  w: 3.5,
  light: false, // not on the slab: in the daylight (tall screens: below)
  margin: 0.07,
  center: new THREE.Vector3(0, WALL.cy, WALL.z + 0.024),
  quad: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
}
// the page's height on the slab for a screen of aspect `a` (it is a × as wide)
export const panelHeight = a => Math.min(WALL.fieldH - 2 * PANEL.margin, 5.2 / a)

// ── Into the daylight (tall screens) ─────────────────────────────────────
// On a screen taller than it is wide the page is tall, and nothing tall is
// set up in a wall, nor left out in a courtyard. There the walk ends in the
// doorway: the doors open on the sunlit courtyard, the visitor steps out of
// the dim hall into it, and the daylight fills the view, as it fills the eyes,
// then clears to the page, flat and whole (rail.js, DAYLIGHT; the light itself
// is temple3d.css, .tj-daylight). The wall's middle slab is then as wide as on
// a wide screen, and blank, seen through the doorway as the doors swing open.
export const lightMode = a => a < 1
// the middle field's width on the wall for a screen of aspect `a`: the page's
// rectangle and a margin, or (in the daylight) as on a wide screen
export const fieldWidth = a => {
  const b = lightMode(a) ? 1.6 : a
  return panelHeight(b) * b + 2 * PANEL.margin
}
export function framePanel(W, H, fovDeg) {
  const P = PANEL, a = W / H
  P.light = lightMode(a)
  const b = P.light ? 1.6 : a
  const [q0, q1, q2, q3] = P.quad
  const tan = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)
  const [out, near, end] = keys.slice(-3)
  out.p.set(0, 2.06, -50.8)
  P.center.set(0, WALL.cy, WALL.z + 0.024)
  P.h = panelHeight(b)
  P.w = P.h * b
  const at = (v, sx, sy) => v.set(sx * P.w / 2, P.center.y + sy * P.h / 2, P.center.z)
  at(q0, -1, 1); at(q1, 1, 1); at(q2, 1, -1); at(q3, -1, -1)
  if (P.light) {
    // the walk: out of the doorway and a few steps on into the courtyard,
    // eyes on the wall across it, while the daylight comes up
    near.p.set(0, 2.0, -52.6)
    end.p.set(0, 1.92, -54.6)
  } else {
    const d = P.h / 2 / tan
    // the walk: out of the doorway, then on, rising a little to the slab's
    // middle, and up to it, square on
    end.p.set(0, P.center.y, P.center.z + d)
    near.p.set(0, P.center.y - 0.04, P.center.z + d + 2.6)
  }
  for (const k of keys) if (k.r >= DOORS_OPEN[1]) k.l.copy(P.center)
  buildRun()
}

export function samplePose(rail, outPos, outLook) {
  if (rail <= keys[0].r) { outPos.copy(keys[0].p); outLook.copy(keys[0].l); return }
  if (rail > RUN.from) {
    // along the curve by distance: a gentle start at the doors, an even walk,
    // and the last stretch, up to the slab, slowed to a stop
    const t = Math.min(1, (rail - RUN.from) / (RAIL_END - RUN.from))
    const u = 1 - Math.pow((1 + Math.cos(Math.PI * t)) / 2, 1.8)
    RUN.pos.getPointAt(u, outPos)
    RUN.look.getPointAt(u, outLook)
    return
  }
  if (PAN.on && rail > PLAQUE_AT && rail < PLAQUE_END) {
    // reading along the plaque: square on to it, from panel to panel
    const s = plaquePan(rail)
    const i = Math.min(PAN.stops.length - 2, Math.floor(s))
    const z = PAN.stops[i] + (PAN.stops[i + 1] - PAN.stops[i]) * (s - i)
    outPos.set(PAN.x, PAN.y, z)
    outLook.set(STONE.x, PAN.y, z)
    return
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1]
    if (rail <= b.r) {
      const t = smooth((rail - a.r) / (b.r - a.r))
      outPos.lerpVectors(a.p, b.p, t)
      outLook.lerpVectors(a.l, b.l, t)
      return
    }
  }
  const last = keys[keys.length - 1]
  outPos.copy(last.p); outLook.copy(last.l)
}

// Light along the rail: bright morning outside, warm lamplight inside the
// hall, and as its doors open the day comes in: the courtyard beyond is in
// full morning sun again.
const LIGHT = [
  { r: 0, elev: 38, sun: '#fff3e0', sunI: 2.6, sky: '#cddaf0', ground: '#8a6a4c', hemiI: 0.45, fog: '#d3dbe4', near: 110, far: 520, glow: 0, bg: 1, env: 1 },
  { r: 1.9, elev: 38, sun: '#fff3e0', sunI: 2.6, sky: '#cddaf0', ground: '#8a6a4c', hemiI: 0.45, fog: '#d3dbe4', near: 90, far: 420, glow: 0, bg: 1, env: 1 },
  // the hall: daylight through the doorway and the window grilles, warmed by
  // the lamps; less of the sky in the polished stone than outside
  { r: 2.25, elev: 34, sun: '#ffe2bd', sunI: 1.25, sky: '#b4936a', ground: '#4a3424', hemiI: 0.85, fog: '#3a2a1c', near: 10, far: 62, glow: 1, bg: 1, env: 0.5 },
  { r: DOORS_OPEN[0], elev: 34, sun: '#ffe2bd', sunI: 1.25, sky: '#b4936a', ground: '#4a3424', hemiI: 0.85, fog: '#3a2a1c', near: 10, far: 62, glow: 1, bg: 1, env: 0.5 },
  // the courtyard: the morning sun from behind the visitor's left, across the
  // wall's face, so its mouldings and carving stand out
  { r: OUT_DOOR + 0.02, elev: 38, sun: '#fff1dc', sunI: 2.5, sky: '#cddaf0', ground: '#8a6a4c', hemiI: 0.5, fog: '#d6dce2', near: 60, far: 320, glow: 0, bg: 1, env: 0.9 },
  { r: 5, elev: 38, sun: '#fff1dc', sunI: 2.5, sky: '#cddaf0', ground: '#8a6a4c', hemiI: 0.5, fog: '#d6dce2', near: 60, far: 320, glow: 0, bg: 1, env: 0.9 },
]
const colorKeys = ['sun', 'sky', 'ground', 'fog']
const numKeys = ['elev', 'sunI', 'hemiI', 'near', 'far', 'glow', 'bg', 'env']
const lightKeys = LIGHT.map(k => {
  const o = { ...k }
  colorKeys.forEach(c => { o[c] = new THREE.Color(k[c]) })
  return o
})
const tmp = {}
colorKeys.forEach(c => { tmp[c] = new THREE.Color() })

export function sampleLight(rail) {
  let a = lightKeys[0], b = lightKeys[0], t = 0
  if (rail >= lightKeys[lightKeys.length - 1].r) {
    a = b = lightKeys[lightKeys.length - 1]
  } else {
    for (let i = 0; i < lightKeys.length - 1; i++) {
      if (rail <= lightKeys[i + 1].r) {
        a = lightKeys[i]; b = lightKeys[i + 1]
        t = smooth(Math.max(0, (rail - a.r) / (b.r - a.r)))
        break
      }
    }
  }
  colorKeys.forEach(c => tmp[c].lerpColors(a[c], b[c], t))
  numKeys.forEach(n => { tmp[n] = a[n] + (b[n] - a[n]) * t })
  return tmp
}
