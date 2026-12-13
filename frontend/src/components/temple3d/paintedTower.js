import * as THREE from 'three'
import { Frame, Mesher, toGeometry, VAULT, STUPI, POT, KALASAM, prastara, pilaster, kumbhaPanjara } from './towerKit'

// A standing lamp (kuthuvilakku), a unit high: its foot, stem, bowl and top.
const LAMP = [[0, 0], [0.3, 0.03], [0.14, 0.12], [0.05, 0.18], [0.05, 0.58], [0.24, 0.66], [0.06, 0.74], [0.05, 0.86], [0, 1]]

/*
 * A painted gopuram of the later Tamil temples, built from code to the
 * measure of the Uthirakosamangai gopuram (the scan it replaces at the gate,
 * kept as a backup): a granite ground storey; above it a storey of brick and
 * lime stucco with great niches either side of the window over the door;
 * seven tiers, each a row of pavilions standing on a corniced band, stepping
 * in as they rise; a pillared storey under the crown; and the crown, a wagon
 * vault with horns curling in over its ends and nine kalasams on its ridge.
 *
 * Painted as these towers are, in the blues, turquoise, greens, pinks and
 * whites sampled from the scan's photographs, over lime plaster
 * (GopuramPainted.jsx lays the plaster's grain and the weathering over it).
 * Architecture only: where the real tower has sculptures of gods this one
 * has none (the journey shows no religious images). Its great niches hold
 * lotus medallions, its recesses pot-and-nest pilasters (kumbha-panjara), and
 * its windows are flanked by colonnettes where door-guardians would stand;
 * its pavilions' niches hold standing lamps.
 *
 * As the Chola tower (cholaTower.js), it is plain triangles in one mesh per
 * material (stucco, granite, the dark of its openings, the gilded kalasams):
 * four draw calls, sharp at any resolution, every vertex carrying its shade
 * times its paint. Only its front is seen from the walk, which keeps to the
 * gateway's axis: the front is drawn in full, the sides more simply, the back
 * plainly.
 *
 * Gopuram3D's frame: the gateway's axis is the z axis, its front looks along
 * +z, the ground is y = 0. Metres.
 */

/* ── Paint ─────────────────────────────────────────────────────────────── */

const rgb = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b] }
// (the colours as the scan's photographs show them, a little brighter: the
// plaster under them and the light of the scene take them down again)
const PAINT = {
  sky: rgb('#5ca6d8'), royal: rgb('#4a76c4'), cobalt: rgb('#3b52b4'),
  teal: rgb('#4fc2b2'), aqua: rgb('#5bbcce'), green: rgb('#5fc690'), leaf: rgb('#62b872'),
  rose: rgb('#c8557f'), pink: rgb('#e892b5'), magenta: rgb('#b25c98'), red: rgb('#c4535d'),
  yellow: rgb('#e4cf62'), cream: rgb('#efe8dc'), white: rgb('#f5f2ee'), lavender: rgb('#ad9de0'),
  recess: rgb('#5679c0'),
}
// the pavilions' bodies, and what goes over them, in turn
const BODY = ['teal', 'pink', 'white', 'green', 'sky', 'cream', 'aqua', 'lavender', 'white', 'leaf', 'rose', 'sky', 'yellow', 'teal']
const ROOF = ['pink', 'teal', 'yellow', 'green', 'sky', 'rose', 'white', 'aqua']
const TRIM = ['white', 'yellow', 'cream', 'pink', 'aqua']
const EAVE = ['royal', 'teal', 'rose', 'green', 'sky', 'red']
const NICHE = ['royal', 'red', 'cobalt', 'rose']

// No two pavilions take quite the same paint: a seeded jitter in strength
// and warmth (reset for every build, so the tower is the same each time).
let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
function vary(c, v = 0.06) {
  const k = 1 + (rnd() - 0.5) * 2 * v, t = (rnd() - 0.5) * 0.06
  return [c[0] * k * (1 + t), c[1] * k, c[2] * k * (1 - t)]
}
const pick = (list, i) => PAINT[list[((i % list.length) + list.length) % list.length]]
function paints(i) {
  return {
    body: vary(pick(BODY, i)), trim: vary(pick(TRIM, i + 2), 0.04), band: vary(pick(TRIM, i + 4), 0.04),
    eave: vary(pick(EAVE, i)), roof: vary(pick(ROOF, i + 1)), niche: vary(pick(NICHE, i)),
    finial: vary(PAINT.yellow, 0.04),
  }
}

/* ── Proportions ───────────────────────────────────────────────────────── */

// (from the scan's elevations, laid over this tower's at one scale)
// The granite ground storey: half sizes of its faces, foot, wall height (its
// wall rising just clear of the door's lintel), and its entablature's height,
// projection and beam.
const GROUND = { x: 7.0, z: 5.16, y: 2.6, h: 2.92, H: 0.42, P: 0.4, beam: 0.07 } // to 5.94
// The great storey above it, in stucco.
const GREAT = { x: 6.95, z: 4.84, y: 5.94, h: 2.0, H: 0.5, P: 0.36, beam: 0.06 } // to 8.44
// The tiers: half sizes of their faces and their heights; each stands on the
// one below (its foot is worked out here). Then the pillared storey under the
// crown (TOP).
const TIERS = [
  { x: 6.84, z: 4.42, h: 1.88 },
  { x: 6.52, z: 4.06, h: 1.88 },
  { x: 6.2, z: 3.72, h: 1.88 },
  { x: 5.88, z: 3.4, h: 1.88 },
  { x: 5.57, z: 3.1, h: 1.88 },
  { x: 5.27, z: 2.82, h: 1.88 },
  { x: 4.99, z: 2.56, h: 1.88 },
]
const TOP = { x: 4.7, z: 2.3, h: 1.95 }
{
  let y = GREAT.y + GREAT.h + GREAT.H
  for (const t of TIERS) { t.y = y; y += t.h }
  TOP.y = y // 21.6
}
// The crown: its neck (half sizes, height) on the top storey, then the shala:
// half length, half width and height of its vault; its kalasams' size.
const CROWN = { y: TOP.y + TOP.h, x: 4.2, z: 2.0, neck: 0.3, L: 3.95, w: 1.45, h: 2.45, kalasam: 0.78 }

/* ── Small helpers ─────────────────────────────────────────────────────── */

// A triangle with given normals, wound to face the way they point.
function triOut(m, a, b, c, na, nb, nc, s = 1) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
  const d = nx * (na[0] + nb[0] + nc[0]) + ny * (na[1] + nb[1] + nc[1]) + nz * (na[2] + nb[2] + nc[2])
  if (d < 0) m.tri(a, c, b, s, s, s, na, nc, nb)
  else m.tri(a, b, c, s, s, s, na, nb, nc)
}
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

// Thin pilaster strips standing on a face.
function strips(K, xs, zf, y0, y1, w, paint) {
  const m = K.m
  m.setPaint(paint)
  for (const x of xs) m.box(x - w / 2, x + w / 2, y0, y1, zf, zf + 0.022, { s: 0.92, top: 0.98 })
}

/**
 * A niche on a face: its ground (the body's colour in shadow), raised jambs
 * and sill, a small arch over it, and a standing lamp in it where the real
 * towers have a figure.
 */
function niche(K, cx, zf, w, y0, y1, pt) {
  const m = K.m, hw = w / 2
  m.setPaint(pt.body)
  m.quad([cx - hw, y0, zf + 0.004], [cx + hw, y0, zf + 0.004], [cx + hw, y1, zf + 0.004], [cx - hw, y1, zf + 0.004], 0.52, 0.52, 0.4, 0.4)
  if (K.fd < 2) return
  m.setPaint(pt.finial)
  m.lathe(cx, y0, zf + 0.03, LAMP, (y1 - y0) * 0.78, 5)
  const t = Math.max(0.022, w * 0.09)
  m.setPaint(pt.trim)
  m.box(cx - hw - t, cx - hw, y0, y1, zf, zf + 0.026, { s: 0.9 })
  m.box(cx + hw, cx + hw + t, y0, y1, zf, zf + 0.026, { s: 0.9 })
  m.box(cx - hw - t * 1.6, cx + hw + t * 1.6, y0 - t, y0, zf, zf + 0.04, { s: 0.92 })
  m.kudu(cx, y1 - w * 0.1, zf, w + 2 * t, w * 0.72, 0.03, { n: 7, s: 0.95 })
}

/**
 * Over a pavilion's body (x0..x1, z0..z1, its top at y; Z: the height of the
 * pavilion zone): the capital band, the eave and the neck. Returns the top
 * of the neck, where its roof goes.
 */
function capital(K, x0, x1, z0, z1, y, Z, pt) {
  const m = K.m, yc = y + 0.05 * Z, ye = yc + 0.065 * Z, yn = ye + 0.045 * Z
  m.setPaint(pt.band)
  m.box(x0 - 0.02, x1 + 0.02, y, yc, z0 - 0.02, z1 + 0.03, { down: 0.5 })
  m.setPaint(pt.eave)
  m.box(x0 - 0.065, x1 + 0.065, yc, ye, z0 - 0.06, z1 + 0.085, { s: 0.92, down: 0.42 })
  m.setPaint(pt.band)
  m.box(x0 + 0.04, x1 - 0.04, ye, yn, z0 + 0.04, z1 - 0.04, { s: 0.78 })
  return yn
}

/* ── Pavilions ─────────────────────────────────────────────────────────── */

// K: { m (the stucco's mesher), stone, dark, gold, fr (the shared frame), det
// (2 at the gate, 1 for the distant towers), fd (the detail of the face in
// hand: the front's is det, the sides' a step less) }. Each pavilion stands
// on y0 in a zone Z high, its front on the face line zf.

/** A kuta: square, domed, a finial on top; kudus on the dome's faces that show. */
function kuta(K, cx, cz, w, y0, Z, pt, kudus = [true, false, false, false]) {
  const m = K.m, hw = w / 2, yb = y0 + 0.55 * Z
  m.setPaint(pt.body)
  m.box(cx - hw, cx + hw, y0, yb, cz - hw, cz + hw, { s: 0.8, top: 0.98 })
  if (K.fd > 1) {
    strips(K, [cx - hw + 0.06 * w, cx + hw - 0.06 * w], cz + hw, y0, yb, 0.08 * w, pt.trim)
    niche(K, cx, cz + hw, 0.42 * w, y0 + 0.13 * Z, yb - 0.13 * Z, pt)
  }
  const yn = capital(K, cx - hw, cx + hw, cz - hw, cz + hw, yb, Z, pt)
  const dh = 0.22 * Z
  m.setPaint(pt.roof)
  m.squareDome(cx, yn, cz, hw * 0.9, dh)
  m.setPaint(pt.finial)
  m.lathe(cx, yn + dh * 0.96, cz, STUPI, 0.12 * Z, K.fd > 1 ? 6 : 4)
  if (K.fd > 1) {
    m.setPaint(pt.trim)
    kudus.forEach((on, dq) => {
      if (!on) return
      K.fr.push(dq, cx, cz)
      m.kudu(0, yn + 0.04 * dh, hw * 0.86, 0.52 * w, 0.66 * dh, 0.1 * hw, { tilt: 0.2, n: 7 })
      K.fr.pop()
    })
  }
}

/** A sala: oblong, under a wagon vault with framed gables, three finials on its ridge. */
function sala(K, cx, zf, w, d, y0, Z, pt) {
  const m = K.m, hw = w / 2, yb = y0 + 0.55 * Z
  m.setPaint(pt.body)
  m.box(cx - hw, cx + hw, y0, yb, zf - d, zf, { s: 0.8, top: 0.98 })
  if (K.fd > 1) {
    strips(K, [cx - hw + 0.045, cx, cx + hw - 0.045], zf, y0, yb, 0.05 * Z, pt.trim)
    for (const sx of [-1, 1]) niche(K, cx + sx * hw * 0.5, zf, 0.27 * w, y0 + 0.13 * Z, yb - 0.13 * Z, pt)
  }
  const yn = capital(K, cx - hw, cx + hw, zf - d, zf, yb, Z, pt)
  const vw = d / 2 - 0.02, vh = 0.25 * Z
  K.fr.push(0, cx, zf - d / 2)
  m.setPaint(pt.roof)
  m.vault(hw - 0.02, yn, vw, vh, { frame: 0, eave: 0.82 })
  m.setPaint(pt.eave)
  if (K.fd > 1) m.vault(hw - 0.02, yn, vw, vh, { surface: false, fill: false, frame: 0.14, d: 0.03, finial: 0.32 })
  m.setPaint(pt.finial)
  for (const fx of K.fd > 1 ? [-hw * 0.55, 0, hw * 0.55] : [0]) m.lathe(fx, yn + vh * 0.97, 0, STUPI, 0.1 * Z, K.fd > 1 ? 6 : 4)
  if (K.fd > 1) {
    // a dormer at the middle of its front, its gable a kudu
    m.setPaint(pt.trim)
    m.kudu(0, yn + 0.02, vw * 0.9, 0.3 * w, 0.85 * vh, 0.05, { tilt: 0.22, n: 8 })
  }
  K.fr.pop()
}

/** A panjara: narrow, its vault running back from a horseshoe gable that faces out. */
function panjara(K, cx, zf, w, d, y0, Z, pt) {
  const m = K.m, hw = w / 2, yb = y0 + 0.52 * Z
  m.setPaint(pt.body)
  m.box(cx - hw, cx + hw, y0, yb, zf - d, zf, { s: 0.78, top: 0.96 })
  if (K.fd > 1) niche(K, cx, zf, 0.46 * w, y0 + 0.13 * Z, yb - 0.11 * Z, pt)
  const yn = capital(K, cx - hw, cx + hw, zf - d, zf, yb, Z, pt)
  const vh = 0.3 * Z
  K.fr.push(3, cx, zf - d / 2)
  m.setPaint(pt.roof)
  m.vault(d / 2, yn, hw - 0.04, vh, { ends: [0, 1], frame: 0 })
  m.setPaint(pt.eave)
  if (K.fd > 1) m.vault(d / 2, yn, hw - 0.04, vh, { ends: [0, 1], surface: false, fill: false, frame: 0.16, d: 0.035, finial: 0.38 })
  K.fr.pop()
}

/**
 * A colonnette in a recess (where the real towers stand their figures): a
 * full pot, a slender shaft rising from it, a capital, and over that a little
 * vault with its gable out (s: the tier's scale).
 */
function colonnette(K, x, zf, y0, y1, s, pt) {
  const m = K.m, top = y0 + 0.78 * (y1 - y0)
  m.setPaint(pt.trim)
  m.lathe(x, y0, zf + 0.08 * s, POT, 0.5 * s, K.fd > 1 ? 7 : 5, 0.95)
  m.setPaint(pt.body)
  m.box(x - 0.045 * s, x + 0.045 * s, y0 + 0.27 * s, top, zf, zf + 0.07 * s, { s: 0.85, top: 0.95 })
  m.setPaint(pt.band)
  m.box(x - 0.1 * s, x + 0.1 * s, top, top + 0.07 * s, zf, zf + 0.13 * s, { down: 0.5 })
  if (K.fd > 1) {
    m.setPaint(pt.roof)
    K.fr.push(3, x, zf + 0.065 * s)
    m.vault(0.065 * s, top + 0.07 * s, 0.12 * s, 0.24 * s, { ends: [0, 1], frame: 0.18, d: 0.02, finial: 0.4 })
    K.fr.pop()
  }
}

/** A lotus medallion facing out at (cx, cy) on the plane zf: ten petals round a seed head. */
function lotus(K, cx, cy, zf, R, petalA, petalB, heart) {
  const m = K.m, n = K.fd > 1 ? 10 : 8
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a)
    const poly = [[0.3, -0.13], [0.62, -0.19], [1, 0], [0.62, 0.19], [0.3, 0.13]]
      .map(([u, v]) => [cx + R * (u * c - v * sn), cy + R * (u * sn + v * c)])
    m.setPaint(i % 2 ? petalA : petalB)
    m.prism(poly, zf, zf + 0.03, 0.95)
  }
  const disc = []
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; disc.push([cx + Math.cos(a) * R * 0.34, cy + Math.sin(a) * R * 0.34]) }
  m.setPaint(heart)
  m.prism(disc, zf, zf + 0.06, 1)
}

/* ── The bands ─────────────────────────────────────────────────────────── */

// The band each tier stands on, the edge of its terrace, as [y, projection,
// paint] (s: the tier's scale): a fillet, a rounded torus, a recessed
// fillet, and a kapota (a cornice with a rolled lip) on which kudus are set.
function bandProfile(y0, s, [a, b, c, d]) {
  const u = v => y0 + v * s
  return [
    [y0, -0.3, a], [y0, 0.02], [u(0.07), 0.02],
    [u(0.07), 0.06, b], [u(0.1), 0.09], [u(0.16), 0.09], [u(0.19), 0.06],
    [u(0.19), 0.03, c], [u(0.24), 0.03],
    [u(0.24), 0.08, d], [u(0.29), 0.18], [u(0.34), 0.2], [u(0.39), 0.16], [u(0.42), 0.07], [u(0.42), 0],
  ]
}

// The stone entablature's profile (towerKit.js), painted band by band: the
// beam, the frieze, the kapota and the band on top.
function paintedPrastara(y0, H, P, beam, [a, b, c, d]) {
  const pts = prastara(y0, H, P, beam).map(p => [...p])
  pts[0][2] = a; pts[3][2] = b; pts[5][2] = c; pts[13][2] = d
  return pts
}

/** Kudus set along a band's kapota, in two paints by turns. */
function kuduRow(K, q, half, line, y, s, A, B) {
  if (K.fd < 2) return
  const n = Math.max(2, Math.round((2 * half) / (0.74 * s))), step = (2 * half) / n
  K.fr.push(q)
  for (let i = 0; i < n; i++) {
    K.m.setPaint(i % 2 ? A : B)
    K.m.kudu(-half + step * (i + 0.5), y + 0.25 * s, line + 0.16 * s, 0.25 * s, 0.19 * s, 0.045 * s, { tilt: 0.3, n: 7 })
  }
  K.fr.pop()
}

/** Kudus along the kapota of an entablature (prastara), standing on its soffit's edge. */
function kapotaKudus(K, q, half, line, y0, H, P, A, B) {
  if (K.fd < 2) return
  const h = 0.42 * H, w = 0.74 * h
  const n = Math.max(1, Math.round((2 * half) / (2.3 * w + 0.3))), step = (2 * half) / n
  K.fr.push(q)
  for (let i = 0; i < n; i++) {
    K.m.setPaint(i % 2 ? A : B)
    K.m.kudu(-half + step * (i + 0.5), y0 + 0.44 * H, line + 0.72 * P, w, h, 0.33 * P, { tilt: 0.2, n: 8 })
  }
  K.fr.pop()
}

/* ── The tiers ─────────────────────────────────────────────────────────── */

/**
 * The window bay at the middle of a tier's front: projecting, with a dark
 * window between stepped jambs, a colonnette either side, and over its eave
 * a great horseshoe gable with a kudu in it.
 */
function windowBay(K, line, y0, Z, w, s, pt) {
  const m = K.m, hw = w / 2, zf = line + 0.16 * s, zb = line - 0.5 * s
  const yb = y0 + 0.6 * Z
  m.setPaint(pt.body)
  m.box(-hw, hw, y0, yb, zb, zf, { s: 0.84, top: 0.98 })
  const ww = 0.25 * s, wy0 = y0 + 0.1 * s, wy1 = yb - 0.13 * s
  K.dark.quad([-ww, wy0, zf + 0.004], [ww, wy0, zf + 0.004], [ww, wy1, zf + 0.004], [-ww, wy1, zf + 0.004])
  m.setPaint(pt.trim)
  for (const sx of [-1, 1]) {
    const a = sx > 0 ? ww : -ww - 0.075 * s, b = sx > 0 ? ww + 0.075 * s : -ww
    m.box(a, b, wy0, wy1, zf, zf + 0.05 * s, { s: 0.88 })
  }
  m.box(-ww - 0.11 * s, ww + 0.11 * s, wy1, wy1 + 0.07 * s, zf, zf + 0.075 * s, { down: 0.5 })
  m.box(-ww - 0.11 * s, ww + 0.11 * s, wy0 - 0.05 * s, wy0, zf, zf + 0.06 * s)
  for (const sx of [-1, 1]) colonnette(K, sx * (hw - 0.2 * s), zf, y0, yb, s, pt)
  const yn = capital(K, -hw, hw, zb, zf, yb, Z, pt)
  const vh = 0.62 * s
  K.fr.push(3, 0, (zb + zf) / 2)
  m.setPaint(pt.roof)
  m.vault((zf - zb) / 2, yn, hw - 0.1 * s, vh, { ends: [0, 1], frame: 0 })
  m.setPaint(pt.eave)
  if (K.det > 1) m.vault((zf - zb) / 2, yn, hw - 0.1 * s, vh, { ends: [0, 1], surface: false, fill: false, frame: 0.13, d: 0.05 * s, finial: 0.3 })
  K.fr.pop()
  if (K.fd > 1) {
    m.setPaint(pt.trim)
    m.kudu(0, yn + 0.04 * s, zf + 0.02, 0.46 * w, 0.78 * vh, 0.05 * s, { n: 9 })
  }
}

// The run of pavilions along a face, from its middle out to the corner kuta:
// in turn, with recesses between them, each recess holding a colonnette.
const SEQ = ['panjara', 'kuta', 'panjara', 'sala']
const WIDTH = { sala: 0.95, panjara: 0.46, kuta: 0.6 }
const GAP = 0.17

function face(K, ti, q, half, line, yp, Z, s, front) {
  const dep = 0.55 * s
  K.fr.push(q)
  let from
  if (front) {
    const w = 1.7 * s
    windowBay(K, line, yp, Z, w, s, { ...paints(ti * 3 + 4), body: vary(PAINT.white, 0.03), roof: vary(PAINT.pink) })
    from = w / 2
  } else {
    const w = 1.3 * s
    sala(K, 0, line, w, dep, yp, Z, paints(ti * 7 + 3))
    from = w / 2
  }
  // as many pavilions as fit with recesses no narrower than GAP between them
  const items = []
  let used = 0
  for (let i = 0; ; i++) {
    const k = SEQ[i % SEQ.length], wk = WIDTH[k] * s * (K.fd > 1 ? 1 : 1.7)
    if ((half - from - used - wk) / (items.length + 2) < GAP * s) break
    items.push(k)
    used += wk
  }
  const g = (half - from - used) / (items.length + 1)
  for (const sx of [-1, 1]) {
    let x = from
    items.forEach((k, j) => {
      const pt = paints(ti * 5 + j * 3 + q)
      if (K.fd > 1 && g > 0.12 * s) colonnette(K, sx * (x + g / 2), line - dep + 0.02, yp, yp + 0.9 * Z, Math.min(s, 4 * g), paints(ti + j * 2 + 1))
      const wk = WIDTH[k] * s * (K.fd > 1 ? 1 : 1.7), cx = sx * (x + g + wk / 2)
      if (k === 'kuta') kuta(K, cx, line - wk / 2, wk, yp, Z, pt)
      else if (k === 'sala') sala(K, cx, line, wk, dep, yp, Z, pt)
      else panjara(K, cx, line, wk, dep, yp, Z, pt)
      x += g + wk
    })
    if (K.fd > 1 && g > 0.12 * s) colonnette(K, sx * (x + g / 2), line - dep + 0.02, yp, yp + 0.9 * Z, Math.min(s, 4 * g), paints(ti + 7))
  }
  K.fr.pop()
}

function tier(K, t, ti) {
  const m = K.m, { x, z, y, h } = t, s = h / 2.1
  const bh = 0.42 * s, yp = y + bh, Z = h - bh - 0.02 * s
  const dep = 0.55 * s, kc = 0.95 * s
  const B = [PAINT.rose, PAINT.red, PAINT.pink], C = [PAINT.yellow, PAINT.white, PAINT.cream], D = [PAINT.teal, PAINT.sky, PAINT.green, PAINT.aqua]
  const bp = [vary(PAINT.recess, 0.04), vary(B[ti % 3], 0.04), vary(C[ti % 3], 0.03), vary(D[ti % 4], 0.04)]
  // the wall behind the pavilions, its deep blue seen in the recesses
  m.setPaint(vary(PAINT.recess, 0.05))
  m.box(-x + dep, x - dep, yp, y + h + 0.06, -z + dep, z - dep, { s: 0.5, top: 0.72, back: 1, up: 0 })
  // the band all round, the terrace's edge, kudus along it
  m.ring(bandProfile(y, s, bp), x, z, { back: true })
  const kA = vary(PAINT.white, 0.03), kB = vary(PAINT.pink)
  K.fd = K.det
  kuduRow(K, 0, x - 0.4, z, y, s, kA, kB)
  K.fd = Math.max(1, K.det - 1)
  kuduRow(K, 1, z - 0.4, x, y, s, kA, kB)
  kuduRow(K, 3, z - 0.4, x, y, s, kA, kB)
  // the corner kutas
  K.fd = K.det
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    kuta(K, sx * (x - kc / 2), sz * (z - kc / 2), kc, yp, Z, paints(ti * 2 + (sz > 0 ? 0 : 5)),
      [sz > 0, sx > 0 && sz > 0, false, sx < 0 && sz > 0])
  }
  // the front in full, the sides more simply
  face(K, ti, 0, x - kc, z, yp, Z, s, true)
  K.fd = Math.max(1, K.det - 1)
  face(K, ti, 1, z - kc, x, yp, Z, s, false)
  face(K, ti, 3, z - kc, x, yp, Z, s, false)
  // the back, never seen from the walk: a plain parapet between the corners
  m.setPaint(vary(PAINT.sky))
  m.box(-x + kc, x - kc, yp, yp + 0.62 * Z, -z, -z + dep, { front: 0, back: 0.9, s: 0.8 })
  K.fd = K.det
}

/* ── The storey under the crown ────────────────────────────────────────── */

// A row of bays between pillars on a band, as on the scan, where figures
// stand in the bays: here pot-and-nest colonnettes and lotus medallions by
// turns, on grounds of deep teal, red and blue; a doorway at the middle under
// a little vault, kutas at the corners, and a cornice over all.
function topStorey(K) {
  const m = K.m, { x, z, y, h } = TOP, s = h / 2.1
  const bh = 0.42 * s, yp = y + bh, y1 = y + h - 0.16
  m.ring(bandProfile(y, s, [vary(PAINT.recess, 0.04), vary(PAINT.red, 0.04), vary(PAINT.white, 0.03), vary(PAINT.teal, 0.04)]), x, z, { back: true })
  const kA = vary(PAINT.white, 0.03), kB = vary(PAINT.pink)
  kuduRow(K, 0, x - 0.4, z, y, s, kA, kB)
  // the wall behind the bays
  const RZ = z - 0.32
  m.setPaint(vary(PAINT.teal, 0.04))
  m.box(-x + 0.3, x - 0.3, yp, y1, -z + 0.3, RZ, { s: 0.55, top: 0.7, back: 1, up: 0 })
  // the corner kutas
  const kc = 0.9
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    kuta(K, sx * (x - kc / 2), sz * (z - kc / 2), kc, yp, y1 - yp + 0.2, paints(50 + (sz > 0 ? 0 : 3)), [sz > 0, false, false, false])
  }
  // the front: the doorway, then the bays out to the corners
  K.fr.push(0)
  const dw = 1.1, zf = z + 0.06
  m.setPaint(vary(PAINT.white, 0.03))
  m.box(-dw / 2 - 0.16, dw / 2 + 0.16, yp, y1, RZ, zf, { s: 0.86, top: 0.98, left: 0.8, right: 0.8 })
  K.dark.quad([-0.3, yp + 0.08, zf + 0.004], [0.3, yp + 0.08, zf + 0.004], [0.3, y1 - 0.42, zf + 0.004], [-0.3, y1 - 0.42, zf + 0.004])
  m.setPaint(vary(PAINT.pink))
  m.box(-0.42, 0.42, y1 - 0.42, y1 - 0.34, zf, zf + 0.08, { down: 0.5 })
  const nb = 3, from = dw / 2 + 0.16, to = x - kc, bw = (to - from) / nb
  for (const sx of [-1, 1]) {
    for (let i = 0; i <= nb; i++) {
      // a pillar
      const px = sx * (from + i * bw)
      m.setPaint(vary(i % 2 ? PAINT.pink : PAINT.white, 0.03))
      m.box(px - 0.07, px + 0.07, yp, y1, RZ, RZ + 0.16, { s: 0.88, top: 0.98 })
      m.setPaint(vary(PAINT.yellow, 0.04))
      m.box(px - 0.13, px + 0.13, y1 - 0.14, y1, RZ, RZ + 0.24, { down: 0.5 })
    }
    for (let i = 0; i < nb; i++) {
      const cx = sx * (from + (i + 0.5) * bw)
      if (i % 2 === 0) {
        colonnette(K, cx, RZ, yp, y1, 1.2, paints(55 + i))
      } else {
        m.setPaint(vary(PAINT.red))
        m.quad([cx - bw * 0.36, yp + 0.2, RZ + 0.004], [cx + bw * 0.36, yp + 0.2, RZ + 0.004], [cx + bw * 0.36, y1 - 0.28, RZ + 0.004], [cx - bw * 0.36, y1 - 0.28, RZ + 0.004], 0.62, 0.62, 0.5, 0.5)
        lotus(K, cx, (yp + y1) / 2 - 0.04, RZ + 0.01, bw * 0.3, vary(PAINT.pink), vary(PAINT.white, 0.03), vary(PAINT.yellow))
      }
    }
  }
  K.fr.pop()
  // the sides and back: plain bays between pillars
  K.fd = Math.max(1, K.det - 1)
  for (const q of [1, 3]) {
    K.fr.push(q)
    for (const px of [-0.8, 0.8]) {
      m.setPaint(vary(PAINT.white, 0.03))
      m.box(px - 0.07, px + 0.07, yp, y1, x - 0.32, x - 0.16, { s: 0.88, top: 0.98 })
    }
    K.fr.pop()
  }
  K.fd = K.det
  // the cornice over all
  m.ring([[y1, -0.3, vary(PAINT.sky)], [y1, 0.12], [y1 + 0.08, 0.2], [y1 + 0.14, 0.12, vary(PAINT.yellow, 0.04)], [y1 + 0.16, 0.06], [y1 + 0.16, 0]], x, z, { back: true })
}

/* ── The great storey ──────────────────────────────────────────────────── */

/** A great niche bay: a block w wide with a tall niche, a prabha arch round its head, a lotus in it. */
function greatNiche(K, cx, zb, zf, y0, y1, w, pt) {
  const m = K.m, hw = w / 2, nw = 0.82, a = cx - nw / 2, b = cx + nw / 2
  const ny0 = y0 + 0.28, ny1 = y0 + 1.4, back = zf - 0.24
  m.setPaint(pt.body)
  m.box(cx - hw, a, y0, y1, zb, zf, { s: 0.86, top: 0.98, right: 0.6 })
  m.box(b, cx + hw, y0, y1, zb, zf, { s: 0.86, top: 0.98, left: 0.6 })
  m.box(a, b, y0, ny0, zb, zf, { s: 0.86, up: 0.7 })
  m.box(a, b, ny1, y1, zb, zf, { s: 0.92, top: 0.98, down: 0.45 })
  m.setPaint(pt.niche)
  m.quad([a, ny0, back], [b, ny0, back], [b, ny1, back], [a, ny1, back], 0.55, 0.55, 0.42, 0.42)
  lotus(K, cx, (ny0 + ny1) / 2, back, 0.32, vary(PAINT.pink), vary(PAINT.white, 0.03), vary(PAINT.yellow))
  strips(K, [cx - hw + 0.09, cx + hw - 0.09], zf, y0, y1, 0.12, pt.trim)
  // the prabha: a great horseshoe ring round the niche's head
  m.setPaint(pt.eave)
  m.kudu(cx, ny1 - 0.62, zf + 0.004, 1.3, 1.18, 0.07, { n: 12, s: 0.96 })
  m.setPaint(pt.band)
  m.box(a - 0.1, b + 0.1, ny0 - 0.08, ny0, zf, zf + 0.08)
}

/** The window over the door: an opening with two columns and a low grille, an eave and an arch over it. */
function greatWindow(K, zb, zf, y0, y1) {
  const m = K.m, hw = 1.7, ow = 1.2, oy0 = y0 + 0.16, oy1 = y0 + 1.58
  const body = vary(PAINT.green), trim = vary(PAINT.white, 0.03), blue = vary(PAINT.sky), cap = vary(PAINT.pink), awning = vary(PAINT.teal)
  m.setPaint(body)
  m.box(-hw, -ow, y0, y1, zb, zf, { s: 0.88, top: 0.98, right: 0.6 })
  m.box(ow, hw, y0, y1, zb, zf, { s: 0.88, top: 0.98, left: 0.6 })
  m.box(-ow, ow, y0, oy0, zb, zf, { s: 0.88, up: 0.7 })
  m.box(-ow, ow, oy1, y1, zb, zf, { s: 0.92, top: 0.98, down: 0.4 })
  K.dark.quad([-ow, oy0, zb + 0.02], [ow, oy0, zb + 0.02], [ow, oy1, zb + 0.02], [-ow, oy1, zb + 0.02])
  // the columns
  for (const sx of [-1, 1]) {
    const x = sx * 0.46, zc = zf - 0.16
    m.setPaint(trim)
    m.lathe(x, oy0, zc, POT, 0.6, K.fd > 1 ? 8 : 6, 0.9)
    m.setPaint(blue)
    m.box(x - 0.07, x + 0.07, oy0 + 0.32, oy1 - 0.22, zc - 0.07, zc + 0.07, { s: 0.85, top: 0.95, back: 1 })
    m.setPaint(cap)
    m.box(x - 0.15, x + 0.15, oy1 - 0.22, oy1 - 0.12, zc - 0.12, zc + 0.12, { down: 0.5, back: 1 })
    m.box(x - 0.24, x + 0.24, oy1 - 0.12, oy1, zc - 0.14, zc + 0.14, { down: 0.5, back: 1 })
  }
  // the grille along the opening's foot
  m.setPaint(trim)
  const gz = zf - 0.05
  m.box(-ow, ow, oy0 + 0.5, oy0 + 0.56, gz - 0.03, gz + 0.03, { down: 0.6 })
  for (let i = 0; i <= 10; i++) {
    const x = -ow + 0.08 + (i * (2 * ow - 0.16)) / 10
    m.box(x - 0.022, x + 0.022, oy0, oy0 + 0.5, gz - 0.022, gz + 0.022, { s: 0.85 })
  }
  // the awning over it, sloping out, a white edge along its lip
  const ax = ow + 0.26, a0 = oy1 + 0.04, a1 = oy1 + 0.3, za = zf + 0.46
  m.setPaint(awning)
  m.quad([-ax, a0, za], [ax, a0, za], [ax, a1, zb], [-ax, a1, zb], 0.98)
  m.quad([ax, a0 - 0.06, za], [-ax, a0 - 0.06, za], [-ax, a1 - 0.06, zb], [ax, a1 - 0.06, zb], 0.45)
  for (const sx of [-1, 1]) m.facing([sx * ax, a0 - 0.06, za], [sx * ax, a0, za], [sx * ax, a1, zb], [sx * ax, a1 - 0.06, zb], [sx, 0, 0], 0.8)
  m.setPaint(trim)
  m.box(-ax, ax, a0 - 0.1, a0 + 0.02, za - 0.02, za + 0.03, { down: 0.6 })
}

function greatStorey(K) {
  const m = K.m, st = GREAT, y0 = st.y, y1 = y0 + st.h, FZ = st.z, RZ = FZ - 0.34
  m.setPaint(vary(PAINT.recess, 0.04))
  m.box(-st.x + 0.34, st.x - 0.34, y0, y1, -st.z + 0.34, RZ, { s: 0.55, top: 0.72, back: 1, up: 0 })
  greatWindow(K, RZ, FZ + 0.1, y0, y1)
  const w = 1.28
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const cx = sx * (1.92 + w / 2 + i * (w + 0.22))
      greatNiche(K, cx, RZ, FZ, y0, y1, w, { ...paints(20 + i * 3), body: vary(i % 2 ? PAINT.green : PAINT.teal), niche: vary(i % 2 ? PAINT.royal : PAINT.red), eave: vary(i % 2 ? PAINT.pink : PAINT.rose), trim: vary(PAINT.white, 0.03), band: vary(PAINT.yellow, 0.04) })
      // the recess beside it: a pair of pilasters
      if (i < 2) strips(K, [sx * (1.92 + w + 0.06 + i * (w + 0.22)), sx * (1.92 + w + 0.16 + i * (w + 0.22))], RZ, y0, y1, 0.06, vary(PAINT.yellow))
    }
    // the corner blocks, front and back
    const c0 = 1.92 + 3 * w + 2 * 0.22
    m.setPaint(vary(PAINT.teal))
    for (const [e, f] of [[FZ - 1.3, FZ], [-st.z, -st.z + 1.3]]) {
      m.box(sx < 0 ? -st.x : c0, sx < 0 ? -c0 : st.x, y0, y1, e, f, { s: 0.86, top: 0.98, back: 1 })
    }
    strips(K, [sx * (c0 + 0.1), sx * (st.x - 0.1)], FZ, y0, y1, 0.12, vary(PAINT.white, 0.03))
  }
  // the sides: two great niches each, more simply
  K.fd = Math.max(1, K.det - 1)
  for (const q of [1, 3]) {
    K.fr.push(q)
    for (const sx of [-1, 1]) greatNiche(K, sx * 1.6, st.x - 0.34, st.x, y0, y1, w, paints(26 + (sx > 0 ? 1 : 0)))
    K.fr.pop()
  }
  K.fd = K.det
  // the entablature, painted band by band, kudus along its kapota
  m.ring(paintedPrastara(y1, st.H, st.P, st.beam, [vary(PAINT.green), vary(PAINT.yellow), vary(PAINT.sky), vary(PAINT.rose)]), st.x, st.z, { back: true })
  const kA = vary(PAINT.white, 0.03), kB = vary(PAINT.pink)
  kapotaKudus(K, 0, st.x - 0.45, st.z, y1, st.H, st.P, kA, kB)
  K.fd = Math.max(1, K.det - 1)
  kapotaKudus(K, 1, st.z - 0.45, st.x, y1, st.H, st.P, kA, kB)
  kapotaKudus(K, 3, st.z - 0.45, st.x, y1, st.H, st.P, kA, kB)
  K.fd = K.det
}

/* ── The granite ground storey ─────────────────────────────────────────── */

function groundStorey(K, door) {
  const m = K.m, st = GROUND, y0 = st.y, y1 = st.y + st.h
  const FZ = st.z, BZ = st.z - 0.05, RZ = st.z - 0.3 // the doorway's bay, the other bays, the recesses
  const SX = st.x, SRX = st.x - 0.3, DB = 2.9
  const dx = door.halfW, dt = door.top
  // the core, behind the recesses, round the passage (whose own lining faces it)
  m.box(-SRX, -dx, y0, y1, -BZ, RZ, { s: 0.9, top: 0.72, back: 1, up: 0, right: 0 })
  m.box(dx, SRX, y0, y1, -BZ, RZ, { s: 0.9, top: 0.72, back: 1, up: 0, left: 0 })
  m.box(-dx, dx, dt, y1, -BZ, RZ, { s: 0.9, top: 0.72, back: 1, up: 0, left: 0, right: 0 })
  // the doorway's bay
  m.box(-DB, -dx, y0, y1, RZ, FZ, { s: 0.94, top: 0.76, right: 0 })
  m.box(dx, DB, y0, y1, RZ, FZ, { s: 0.94, top: 0.76, left: 0 })
  m.box(-dx, dx, dt, y1, RZ, FZ, { s: 0.94, top: 0.76, left: 0, right: 0 })
  for (const sx of [-1, 1]) {
    // a bay either side of the doorway's, then the corner block, recesses between
    const [a, b] = sx < 0 ? [-4.55, -3.25] : [3.25, 4.55]
    m.box(a, b, y0, y1, RZ, BZ, { s: 0.94, top: 0.76 })
    for (const sz of [-1, 1]) {
      const [c, d] = sx < 0 ? [-SX, -4.9] : [4.9, SX]
      const [e, f] = sz < 0 ? [-BZ, -BZ + 1.45] : [BZ - 1.45, BZ]
      m.box(c, d, y0, y1, e, f, { s: 0.94, top: 0.76, back: 1 })
    }
    for (const px of [2.22, 2.62, 3.45, 4.35, 5.12, 5.78, 6.5]) pilaster(K, sx * px, px < DB ? FZ : BZ, y0 + 0.02, y1, 0.24)
    for (const px of [3.07, 4.72]) kumbhaPanjara(K, sx * px, RZ, y0 + 0.02, y1)
  }
  // the sides: a middle bay between the corner blocks, recesses either side
  for (const q of [1, 3]) {
    K.fr.push(q)
    m.box(-1.3, 1.3, y0, y1, SRX - 0.01, SX, { s: 0.94, top: 0.76 })
    for (const px of [-0.95, 0.95]) pilaster(K, px, SX, y0 + 0.02, y1, 0.24)
    for (const px of [-2.4, 2.4]) kumbhaPanjara(K, px, SRX, y0 + 0.02, y1)
    K.fr.pop()
  }
  m.ring(prastara(y1, st.H, st.P, st.beam), st.x, st.z, { back: true })
  const plain = [1, 1, 1]
  kapotaKudus(K, 0, st.x - 0.45, st.z, y1, st.H, st.P, plain, plain)
  K.fd = Math.max(1, K.det - 1)
  kapotaKudus(K, 1, st.z - 0.45, st.x, y1, st.H, st.P, plain, plain)
  kapotaKudus(K, 3, st.z - 0.45, st.x, y1, st.H, st.P, plain, plain)
  K.fd = K.det
}

/* ── The crown ─────────────────────────────────────────────────────────── */

// The vault's long faces, painted in a lattice of diamonds: each cell of the
// surface is cut on its diagonals, its upper and lower quarters in one
// paint, its side quarters in the other, so the cells' quarters meet in
// diamonds of the two paints by turns. Along its foot a band, and under the
// ridge three more (bands: [foot, and the three from the lowest]).
function latticeVault(K, L, y0, w, h, A, B, bands) {
  const m = K.m, sec = [], half = []
  // (the section's every segment split in two, for diamonds of a finer mesh)
  VAULT.forEach(([u, v], i) => {
    if (i) half.push([(VAULT[i - 1][0] + u) / 2, (VAULT[i - 1][1] + v) / 2])
    half.push([u, v])
  })
  for (const [u, v] of half) sec.push([u * w, v * h])
  for (let i = half.length - 2; i >= 0; i--) sec.push([-half[i][0] * w, half[i][1] * h])
  const n = sec.length
  const nrm = sec.map((_, i) => {
    const a = sec[Math.max(0, i - 1)], b = sec[Math.min(n - 1, i + 1)]
    return norm([0, -(b[0] - a[0]), b[1] - a[1]])
  })
  const nx = Math.max(6, Math.round((2 * L) / (K.det > 1 ? 0.26 : 0.6)))
  const shade = y => 0.84 + 0.16 * (y / h)
  for (let i = 0; i < n - 1; i++) {
    const [za, ya] = sec[i], [zb, yb] = sec[i + 1], na = nrm[i], nb = nrm[i + 1]
    const nE = norm([0, na[1] + nb[1], na[2] + nb[2]])
    const s = shade((ya + yb) / 2), v = (ya + yb) / 2 / h
    if (v < 0.06 || v > 0.82) {
      m.setPaint(v < 0.06 ? bands[0] : v < 0.88 ? bands[1] : v < 0.94 ? bands[2] : bands[3])
      const A0 = [-L, y0 + ya, za], B0 = [L, y0 + ya, za], B1 = [L, y0 + yb, zb], A1 = [-L, y0 + yb, zb]
      triOut(m, A0, B0, B1, na, na, nb, s)
      triOut(m, A0, B1, A1, na, nb, nb, s)
      continue
    }
    for (let j = 0; j < nx; j++) {
      const x0 = -L + (2 * L * j) / nx, x1 = -L + (2 * L * (j + 1)) / nx
      const A0 = [x0, y0 + ya, za], B0 = [x1, y0 + ya, za], B1 = [x1, y0 + yb, zb], A1 = [x0, y0 + yb, zb]
      const E = [(x0 + x1) / 2, y0 + (ya + yb) / 2, (za + zb) / 2]
      m.setPaint(A)
      triOut(m, A0, B0, E, na, na, nE, s)
      triOut(m, B1, A1, E, nb, nb, nE, s)
      m.setPaint(B)
      triOut(m, B0, B1, E, na, nb, nE, s)
      triOut(m, A1, A0, E, nb, na, nE, s)
    }
  }
}

// A horn at an end of the crown: a tapering curl rising from the shoulder of
// the gable and turning outwards (side: -1 or 1), as the makara ends of
// these crowns do.
function horn(K, x0, y0, side, size, body, tip) {
  const m = K.m, N = K.det > 1 ? 16 : 9, R = K.det > 1 ? 8 : 6
  const curve = new THREE.CatmullRomCurve3([[0, 0], [0.03, 0.35], [0.1, 0.7], [0.25, 0.95], [0.42, 1.02], [0.52, 0.9], [0.5, 0.78]]
    .map(([u, v]) => new THREE.Vector3(x0 + side * u * size, y0 + v * size, 0)))
  const Zv = new THREE.Vector3(0, 0, 1)
  const rings = []
  for (let i = 0; i <= N; i++) {
    const t = i / N, c = curve.getPointAt(t), T = curve.getTangentAt(t)
    const Nn = new THREE.Vector3().crossVectors(Zv, T).normalize()
    const r = size * 0.2 * (1 - 0.78 * t)
    const ring = []
    for (let k = 0; k < R; k++) {
      const a = (k / R) * Math.PI * 2
      const nv = Nn.clone().multiplyScalar(Math.cos(a)).addScaledVector(Zv, Math.sin(a))
      const p = c.clone().addScaledVector(Nn, Math.cos(a) * r).addScaledVector(Zv, Math.sin(a) * r * 0.8)
      ring.push({ p: p.toArray(), n: nv.toArray() })
    }
    rings.push(ring)
  }
  // (its foot closed)
  m.setPaint(body)
  const T0 = curve.getTangentAt(0).negate().toArray(), c0 = curve.getPointAt(0).toArray()
  for (let k = 0; k < R; k++) triOut(m, c0, rings[0][k].p, rings[0][(k + 1) % R].p, T0, T0, T0, 0.8)
  for (let i = 0; i < N; i++) {
    m.setPaint(i < N * 0.84 ? body : tip)
    for (let k = 0; k < R; k++) {
      const a = rings[i][k], b = rings[i][(k + 1) % R], c = rings[i + 1][(k + 1) % R], d = rings[i + 1][k]
      triOut(m, a.p, b.p, c.p, a.n, b.n, c.n, 0.95)
      triOut(m, a.p, c.p, d.p, a.n, c.n, d.n, 0.95)
    }
  }
}

// A dormer on the crown's long face: a small vault running out of the shala,
// ending in a great framed gable with a dark arched opening.
function dormer(K, reach, y0, w, h, body, frame) {
  const m = K.m
  K.fr.push(3, 0, reach / 2)
  m.setPaint(body)
  m.vault(reach / 2, y0, w, h, { ends: [0, 1], frame: 0, eave: 0.8 })
  m.setPaint(frame)
  m.vault(reach / 2, y0, w, h, { ends: [0, 1], surface: false, fill: false, frame: 0.16, d: 0.12, finial: 0.4 })
  K.fr.pop()
  // in its gable (the plane z = reach), a lotus on a red ground under an arch
  const z = reach + 0.006, aw = w * 0.62, pts = [[aw, y0 + 0.08]]
  for (let i = 0; i <= 12; i++) {
    const t = (i / 12) * Math.PI
    pts.push([Math.cos(t) * aw, y0 + 0.08 + Math.min(h * 0.66, h * 0.28 + Math.sin(t) * h * 0.4)])
  }
  pts.push([-aw, y0 + 0.08])
  m.setPaint(vary(PAINT.red))
  m.prism(pts, z - 0.004, z, 0.72)
  lotus(K, 0, y0 + h * 0.4, z, w * 0.4, vary(PAINT.pink), vary(PAINT.white, 0.03), vary(PAINT.yellow))
}

function crown(K) {
  const m = K.m, { y, x, z, neck, L, w, h, kalasam } = CROWN, yv = y + neck
  // the neck, a band round its top
  m.setPaint(vary(PAINT.green))
  m.box(-x, x, y, yv, -z, z, { back: 1, s: 0.84 })
  m.setPaint(vary(PAINT.yellow))
  m.box(-x - 0.06, x + 0.06, yv - 0.1, yv, -z - 0.06, z + 0.06, { back: 1, down: 0.5 })
  // small pavilions on the ledge before the vault
  for (const sx of [-1, 1]) for (const fx of [1.35, 3.05]) {
    kuta(K, sx * fx, z - 0.32, 0.56, yv, 1.05, paints(40 + (fx > 2 ? 1 : 0)))
  }
  // the vault, its faces in a lattice, its ends framed
  latticeVault(K, L, yv, w, h, vary(PAINT.rose, 0.03), vary(PAINT.pink, 0.03), [vary(PAINT.green), vary(PAINT.sky), vary(PAINT.pink), vary(PAINT.cream, 0.03)])
  m.setPaint(vary(PAINT.sky))
  m.vault(L, yv, w, h, { surface: false, frame: 0 })
  m.setPaint(vary(PAINT.royal))
  m.vault(L, yv, w, h, { surface: false, fill: false, frame: 0.12, d: 0.18, finial: 0.34 })
  // the horns
  for (const end of [-1, 1]) horn(K, end * (L + 0.16), yv + 0.42 * h, -end, 2.2, vary(PAINT.royal), vary(PAINT.white, 0.03))
  // the dormers: a great one at the middle of each long face
  for (const q of [0, 2]) {
    K.fr.push(q)
    dormer(K, w + 0.4, yv, 0.9, 1.8, vary(PAINT.white, 0.03), vary(PAINT.royal))
    K.fr.pop()
  }
  // the ridge and its kalasams
  m.setPaint(vary(PAINT.cream, 0.03))
  m.box(-L + 0.25, L - 0.25, yv + h - 0.05, yv + h + 0.13, -0.17, 0.17, { back: 1 })
  for (let i = 0; i < 9; i++) K.gold.lathe(-2.6 + i * 0.65, yv + h + 0.12, 0, KALASAM, kalasam, K.det > 1 ? 14 : 8)
}

/* ── The whole tower ───────────────────────────────────────────────────── */

/**
 * The tower's meshes as arrays (Mesher.arrays), one per material: { stucco,
 * stone, dark, gold }. det 2: everything (the gate); 1: without the small
 * ornament (the distant towers). door: the passage's half width and the
 * height of its ceiling. (towerWorker.js builds them off the page's thread.)
 */
export function paintedTowerArrays(det, door) {
  seed = 7
  const fr = new Frame()
  const stucco = new Mesher(fr), stone = new Mesher(fr), dark = new Mesher(fr), gold = new Mesher(fr)
  const K = { m: stone, stone, dark, gold, fr, det, fd: det }
  groundStorey(K, door)
  K.m = stucco
  greatStorey(K)
  TIERS.forEach((t, i) => tier(K, t, i))
  topStorey(K)
  crown(K)
  // (each mesh's triangles nearest the walk first, so that what stands
  // behind them is not shaded only to be covered)
  const from = [0, 6, 48]
  return { stucco: stucco.arrays(from), stone: stone.arrays(from), dark: dark.arrays(), gold: gold.arrays() }
}

const built = new Map()

/** The same as geometries, built here and now; once for each and shared. */
export function paintedTower(det, door) {
  const key = `${det}:${door.halfW}:${door.top}`
  if (!built.has(key)) {
    const a = paintedTowerArrays(det, door)
    built.set(key, Object.fromEntries(Object.entries(a).map(([k, v]) => [k, toGeometry(v)])))
  }
  return built.get(key)
}
