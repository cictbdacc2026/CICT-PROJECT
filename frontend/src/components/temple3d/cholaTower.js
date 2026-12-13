import { Frame, Mesher, toGeometry, STUPI, KALASAM, prastara, pilaster, pediment, kumbhaPanjara } from './towerKit'

/*
 * A gopuram in the manner of the Keralantakan gateway of the great temple at
 * Thanjavur (Rajaraja Chola, 1010 CE), built from code rather than scanned:
 * a granite ground storey and first tier, four tiers above them in brick and
 * lime stucco, and a wagon-vaulted crown (shala) bearing seven kalasams.
 *
 * Architecture only, no figures: pilasters with their capitals and corbels,
 * empty niches under small vaulted pediments, pot-and-nest pilasters
 * (kumbha-panjara) in the recesses, corniced eaves (kapota) set with
 * horseshoe dormers (kudu), and on every terrace a parapet of miniature
 * pavilions (hara): domed kutas at the corners, vaulted salas at the middle
 * of each face, nest-gabled panjaras and low linking cloisters between them.
 *
 * Everything is drawn as plain triangles into one mesh per material (granite,
 * stucco, the dark of the openings, the gilded kalasams), so the whole tower
 * costs four draw calls, and its edges stay sharp at any screen's resolution.
 * Every vertex carries a shade (its colour attribute) for the occlusion of
 * recesses, soffits and the feet of walls, which a scene without shadows
 * (the light tier) still shows.
 *
 * Gopuram3D's frame: the gateway's axis is the z axis, its front looks along
 * +z, the ground is y = 0. Metres.
 */

/* ── Proportions ───────────────────────────────────────────────────────── */

// Storeys: half sizes of the wall faces (x, z), foot of the wall (y), wall
// height (h), entablature height (H), kapota projection (P). The first two
// are granite; the hara standing on each storey's terrace is a[i] high
// (none on the last, the crown's neck, which carries the shala).
// The tiers step in 0.7 m a side (0.6 m front and back): a broad, straight-
// sided pyramid, as Chola gopurams are, under a crown 60% as long as the base.
const STOREYS = [
  { x: 8.06, z: 5.16, y: 2.6, h: 4.65, H: 1.47, P: 0.78, beam: 0.1 }, // ground storey, to 8.72
  { x: 7.36, z: 4.54, y: 8.72, h: 2.78, H: 0.9, P: 0.56, beam: 0.08 }, // to 12.4
  { x: 6.66, z: 3.92, y: 12.4, h: 2.55, H: 0.85, P: 0.52, beam: 0.08 }, // to 15.8
  { x: 5.96, z: 3.32, y: 15.8, h: 2.35, H: 0.8, P: 0.48, beam: 0.07 }, // to 18.95
  { x: 5.26, z: 2.74, y: 18.95, h: 2.15, H: 0.75, P: 0.44, beam: 0.07 }, // to 21.85
  { x: 4.56, z: 2.18, y: 21.85, h: 1.5, H: 0.6, P: 0.38, beam: 0.06 }, // the crown's neck, to 23.95
]
const HARA = [1.55, 1.4, 1.3, 1.2, 1.05]
const STONE_STOREYS = 2
const CROWN_Y = 23.95
const CROWN = { L: 4.9, w: 2.4, h: 2.55 } // the shala: half length, half width, height

/** Half sizes of the ground storey's walls, for the plinth beneath it. */
export const CHOLA_BASE = { x: STOREYS[0].x, z: STOREYS[0].z }

/* ── Parts ─────────────────────────────────────────────────────────────── */

/** A niche (koshta) cut into a bay: its four surrounding blocks, its back, frame and pediment. */
function nicheBay(K, x0, x1, y0, y1, zb, zf, nx, nw, ny0, ny1) {
  const m = K.m, a = nx - nw / 2, b = nx + nw / 2, back = Math.max(zb + 0.02, zf - 0.22)
  m.box(x0, a, y0, y1, zb, zf, { s: 0.92, top: 0.8, right: 0.62 })
  m.box(b, x1, y0, y1, zb, zf, { s: 0.92, top: 0.8, left: 0.62 })
  m.box(a, b, y0, ny0, zb, zf, { s: 0.92, up: 0.75 })
  m.box(a, b, ny1, y1, zb, zf, { s: 0.9, top: 0.8, down: 0.4 })
  m.quad([a, ny0, back], [b, ny0, back], [b, ny1, back], [a, ny1, back], 0.5, 0.5, 0.36, 0.36)
  // its frame: a sill, slender pilasters either side, a lintel and the pediment
  m.box(a - 0.24, b + 0.24, ny0 - 0.16, ny0, zf, zf + 0.12, { s: 0.92 })
  for (const px of [a - 0.1, b + 0.1]) pilaster(K, px, zf, ny0, ny1, 0.15, { full: K.det > 1 })
  pediment(K, nx, zf, ny1, nw / 2 + 0.16, 1.0)
}

/* the hara: miniature pavilions on a terrace; a is its height, σ its scale */

function kuta(K, cx, cz, k, y, a, kudus) {
  const m = K.m, hk = k / 2
  const b0 = y + 0.12 * a, b1 = y + 0.5 * a, c1 = y + 0.6 * a, g1 = y + 0.68 * a, dh = 0.28 * a, o = 0.08 * a
  m.box(cx - hk, cx + hk, b0, b1, cz - hk, cz + hk, { s: 0.74, top: 0.97, back: 1 })
  m.box(cx - hk - o, cx + hk + o, b1, c1, cz - hk - o, cz + hk + o, { back: 1, down: 0.45 })
  m.box(cx - 0.36 * k, cx + 0.36 * k, c1, g1, cz - 0.36 * k, cz + 0.36 * k, { s: 0.8, back: 1 })
  m.squareDome(cx, g1, cz, 0.43 * k, dh)
  m.lathe(cx, g1 + dh * 0.96, cz, STUPI, 0.17 * a, K.det > 1 ? 8 : 6)
  if (K.det > 1) {
    for (const [on, dq] of [[kudus.front, 0], [kudus.right, 1], [kudus.back, 2], [kudus.left, 3]]) {
      if (!on) continue
      K.fr.push(dq, cx, cz)
      m.box(-hk, -hk + 0.11 * k, b0, b1, hk, hk + 0.025, { s: 0.92 })
      m.box(hk - 0.11 * k, hk, b0, b1, hk, hk + 0.025, { s: 0.92 })
      // (set into the dome's bulge, standing just proud of it)
      m.kudu(0, g1 + 0.06 * dh, 0.4 * k, 0.42 * k, 0.62 * dh, 0.06 * k, { tilt: 0.15, n: 7 })
      K.fr.pop()
    }
  }
}

function sala(K, cx, zf, hl, dep, y, a) {
  const m = K.m
  const b0 = y + 0.12 * a, b1 = y + 0.5 * a, c1 = y + 0.6 * a, g1 = y + 0.66 * a, o = 0.08 * a
  m.box(cx - hl, cx + hl, b0, b1, zf - dep, zf, { s: 0.74, top: 0.97 })
  if (K.det > 1) for (const px of [-hl + 0.07 * a, -hl / 3, hl / 3, hl - 0.07 * a]) m.box(cx + px - 0.05 * a, cx + px + 0.05 * a, b0, b1, zf, zf + 0.025, { s: 0.92 })
  m.box(cx - hl - o, cx + hl + o, b1, c1, zf - dep - 0.04, zf + o, { down: 0.45 })
  m.box(cx - hl + 0.04 * a, cx + hl - 0.04 * a, c1, g1, zf - dep + 0.05, zf - 0.03, { s: 0.8 })
  K.fr.push(0, cx, zf - dep / 2)
  const vw = dep / 2 - 0.02 * a, vh = 0.32 * a
  m.vault(hl - 0.03 * a, g1, vw, vh, { frame: 0.13, d: 0.04 * a, finial: 0.32 })
  for (const fx of [-hl * 0.55, 0, hl * 0.55]) m.lathe(fx, g1 + vh * 0.98, 0, STUPI, 0.13 * a, K.det > 1 ? 7 : 5)
  if (K.det > 1) {
    // the dormer at the middle of its long face
    K.fr.push(3, 0, (vw + 0.12 * a) / 2)
    m.vault((vw + 0.12 * a) / 2, g1, 0.2 * a, 0.25 * a, { ends: [0, 1], frame: 0.16, d: 0.03 * a, finial: 0.35 })
    K.fr.pop()
  }
  K.fr.pop()
}

function panjara(K, cx, zf, P, dep, y, a) {
  const m = K.m
  const b0 = y + 0.12 * a, b1 = y + 0.48 * a, c1 = y + 0.57 * a, g1 = y + 0.63 * a, o = 0.07 * a
  m.box(cx - P / 2, cx + P / 2, b0, b1, zf - dep, zf, { s: 0.72, top: 0.95 })
  m.box(cx - P / 2 - o, cx + P / 2 + o, b1, c1, zf - dep, zf + o, { down: 0.45 })
  m.box(cx - P / 2 + 0.05 * a, cx + P / 2 - 0.05 * a, c1, g1, zf - dep, zf - 0.04, { s: 0.8 })
  K.fr.push(3, cx, zf - dep / 2)
  m.vault(dep / 2, g1, P / 2 - 0.06 * a, 0.32 * a, { ends: [0, 1], frame: 0.15, d: 0.04 * a, finial: 0.38 })
  K.fr.pop()
}

function harantara(K, x0, x1, zf, y, a) {
  const m = K.m, sg = a / 1.55, set = 0.14 * sg, dep = 0.62 * sg
  if (x1 - x0 < 0.05) return
  m.box(x0, x1, y + 0.12 * a, y + 0.42 * a, zf - set - dep, zf - set, { s: 0.5, top: 0.7 })
  m.box(x0, x1, y + 0.42 * a, y + 0.48 * a, zf - set - dep, zf - set + 0.06 * a, { s: 0.85, down: 0.5 })
  m.box(x0 + 0.03, x1 - 0.03, y + 0.48 * a, y + 0.54 * a, zf - set - dep, zf - set - 0.06, { s: 0.8 })
  if (K.det > 1 && x1 - x0 > 0.55 * sg) m.kudu((x0 + x1) / 2, y + 0.47 * a, zf - set + 0.02, 0.3 * sg, 0.36 * sg, 0.03 * sg, { tilt: 0.2, n: 7, s: 0.9 })
}

/** One face of a hara between its corner kutas: a sala at the middle, panjaras and cloisters either side. */
function haraRun(K, q, half, line, y, a, mid) {
  const sg = a / 1.55, P = 1.05 * sg, dep = 0.95 * sg, Ht = 0.95 * sg
  K.fr.push(q)
  sala(K, 0, line, mid / 2, 1.0 * sg, y, a)
  const avail = half - mid / 2
  const np = Math.max(0, Math.round((avail - Ht) / (P + Ht)))
  const H = (avail - np * P) / (np + 1)
  for (const sx of [-1, 1]) {
    let x = mid / 2
    for (let i = 0; i <= np; i++) {
      const xa = x, xb = x + H
      harantara(K, Math.min(sx * xa, sx * xb), Math.max(sx * xa, sx * xb), line, y, a)
      x += H
      if (i < np) { panjara(K, sx * (x + P / 2), line, P, dep, y, a); x += P }
    }
  }
  K.fr.pop()
}

function hara(K, hx, hz, y, a) {
  const m = K.m, sg = a / 1.55, k = 1.3 * sg, dep = 1.0 * sg, bh = 0.12 * a
  // the continuous base under them all
  m.box(-hx, hx, y, y + bh, hz - dep, hz, { s: 0.85 })
  m.box(-hx, hx, y, y + bh, -hz, -hz + dep, { front: 0, back: 0.85 })
  m.box(hx - dep, hx, y, y + bh, -hz + dep, hz - dep, { front: 0, s: 0.85 })
  m.box(-hx, -hx + dep, y, y + bh, -hz + dep, hz - dep, { front: 0, s: 0.85 })
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    kuta(K, sx * (hx - k / 2), sz * (hz - k / 2), k, y, a, { front: sz > 0, back: false, right: sx > 0, left: sx < 0 })
  }
  haraRun(K, 0, hx - k, hz, y, a, 2.8 * sg)
  haraRun(K, 1, hz - k, hx, y, a, Math.min(2.0 * sg, (hz - k) * 0.9))
  haraRun(K, 3, hz - k, hx, y, a, Math.min(2.0 * sg, (hz - k) * 0.9))
  // the back, never seen: a plain parapet
  m.box(-hx + k, hx - k, y + bh, y + 0.5 * a, -hz, -hz + dep * 0.6, { front: 0, back: 0.8 })
}

/**
 * Kudus set along a kapota: each stands on the outer edge of the soffit, in
 * front of the hanging lip, and reaches back into the cornice.
 */
function kapotaKudus(K, q, half, line, st) {
  if (K.det < 2) return
  const { H, P } = st, y0 = st.y + st.h
  const h = 0.42 * H, w = 0.74 * h
  const n = Math.max(1, Math.round((2 * half) / (2.3 * w + 0.3)))
  const step = (2 * half) / n
  K.fr.push(q)
  for (let i = 0; i < n; i++) {
    K.m.kudu(-half + step * (i + 0.5), y0 + 0.44 * H, line + 0.72 * P, w, h, 0.33 * P, { tilt: 0.2, n: 8 })
  }
  K.fr.pop()
}

/** A small frieze of blocks in the valabhi under the kapota. */
function frieze(K, q, half, line, st) {
  if (K.det < 2) return
  const { H } = st, y0 = st.y + st.h
  const ya = y0 + 0.24 * H, yb = y0 + 0.38 * H, w = 0.13 * (H / 0.9) + 0.04
  const n = Math.round((2 * half) / (w * 2.6))
  const step = (2 * half) / n
  K.fr.push(q)
  for (let i = 0; i < n; i++) {
    const x = -half + step * (i + 0.5)
    K.m.box(x - w / 2, x + w / 2, ya, yb, line, line + 0.06, { s: 0.85, top: 0.7 })
  }
  K.fr.pop()
}

/**
 * The opening at the middle of a tier's face, a doorway out on to the terrace:
 * a dark void behind two stepped jambs, a sill and a lintel, with a kudu arch
 * in relief above it.
 */
function tierWindow(K, zf, y0, y1, hw, top) {
  const m = K.m
  K.dark.quad([-hw, y0, zf + 0.004], [hw, y0, zf + 0.004], [hw, y1, zf + 0.004], [-hw, y1, zf + 0.004])
  const t = 0.07 + hw * 0.2
  for (const [dx, dz] of [[0, 0.16], [t * 0.8, 0.08]]) {
    m.box(-hw - t - dx, -hw - dx, y0, y1, zf, zf + dz, { s: 0.8, right: 0.55 })
    m.box(hw + dx, hw + t + dx, y0, y1, zf, zf + dz, { s: 0.8, left: 0.55 })
  }
  m.box(-hw - t * 2, hw + t * 2, y0 - 0.1, y0, zf, zf + 0.2, { s: 0.9 })
  m.box(-hw - t * 2, hw + t * 2, y1, y1 + 0.13, zf, zf + 0.22, { down: 0.5 })
  if (K.det > 1 && top - y1 > 0.45) {
    const kh = Math.min(top - y1 - 0.2, (hw + t) * 2.1)
    m.kudu(0, y1 + 0.15, zf, (hw + t) * 1.7, kh, 0.06, { n: 9, s: 0.95 })
  }
}

/** Pilasters along one face of a tier, from its middle bay out to the corner. */
function facePilasters(K, q, from, half, line, y0, y1, w) {
  const n = Math.max(1, Math.round((half - 0.13 - from) / 1.25))
  K.fr.push(q)
  for (let i = 0; i <= n; i++) {
    const p = from + ((half - 0.13 - from) * i) / n
    for (const sx of [-1, 1]) pilaster(K, sx * p, line, y0, y1, w)
  }
  K.fr.pop()
}

/** A tier's walls (storeys above the ground): core, middle bays, opening, pilasters, entablature. */
function tier(K, st) {
  const m = K.m, { x, z, y, h } = st, y1 = y + h, ym = y + 0.55 * h
  m.box(-x, x, y, ym, -z, z, { s: 0.48, top: 0.9, back: 1, up: 0 })
  m.box(-x, x, ym, y1, -z, z, { s: 0.92, top: 0.74, back: 1, up: 0 })
  const fb = 0.18 * x + 0.15, sb = 0.22 * z + 0.25, pw = 0.07 + 0.07 * h
  m.box(-fb, fb, y, y1, z - 0.01, z + 0.16, { s: 0.62, top: 0.84 })
  for (const q of [1, 3]) { K.fr.push(q); m.box(-sb, sb, y, y1, x - 0.01, x + 0.14, { s: 0.62, top: 0.84 }); K.fr.pop() }
  if (st !== STOREYS[STOREYS.length - 1]) tierWindow(K, z + 0.16, y + 0.4 * h, y + 0.72 * h, Math.max(0.24, 0.22 * fb), y1 - 0.04)
  for (const sx of [-1, 1]) pilaster(K, sx * (fb - pw * 0.8), z + 0.16, y, y1, pw * 0.85)
  facePilasters(K, 0, fb + 0.2, x, z, y, y1, pw)
  facePilasters(K, 1, sb + 0.2, z, x, y, y1, pw)
  facePilasters(K, 3, sb + 0.2, z, x, y, y1, pw)
  m.ring(prastara(y1, st.H, st.P, st.beam), x, z)
  frieze(K, 0, x - 0.3, z + 0.015, st)
  kapotaKudus(K, 0, x - 0.35, z, st)
  kapotaKudus(K, 1, z - 0.35, x, st)
  kapotaKudus(K, 3, z - 0.35, x, st)
}

/**
 * The granite ground storey: the doorway's bay, niche bays and corner bays on
 * the front with recesses between them (each holding a kumbha-panjara), the
 * sides likewise, and the passage through it all. door: the passage's half
 * width and the height of its ceiling, from Gopuram3D.
 */
function groundStorey(K, door) {
  const m = K.m, st = STOREYS[0]
  const y0 = st.y, y1 = st.y + st.h
  const FZ = st.z, BZ = st.z - 0.06, RZ = st.z - 0.42 // faces: the doorway's bay, other bays, recesses
  const SX = st.x, SRX = st.x - 0.36
  const dx = door.halfW, dt = door.top
  // the core, behind the recess planes, round the passage
  // (the faces towards the passage are behind its stone lining)
  m.box(-SRX, -dx, y0, y1, -BZ, RZ, { s: 0.9, top: 0.72, back: 1, up: 0, right: 0 })
  m.box(dx, SRX, y0, y1, -BZ, RZ, { s: 0.9, top: 0.72, back: 1, up: 0, left: 0 })
  m.box(-dx, dx, dt, y1, -BZ, RZ, { s: 0.9, top: 0.72, back: 1, up: 0, left: 0, right: 0 })
  // the doorway's bay, round the door frame
  m.box(-3.3, -dx, y0, y1, RZ, FZ, { s: 0.94, top: 0.76, right: 0 })
  m.box(dx, 3.3, y0, y1, RZ, FZ, { s: 0.94, top: 0.76, left: 0 })
  m.box(-dx, dx, dt, y1, RZ, FZ, { s: 0.94, top: 0.76, left: 0, right: 0 })
  for (const sx of [-1, 1]) {
    // a niche bay and a corner bay either side
    const [a, b] = sx < 0 ? [-5.94, -3.76] : [3.76, 5.94]
    nicheBay(K, a, b, y0, y1, RZ, BZ, sx * 4.85, 1.04, 3.4, 5.5)
    const [c, d] = sx < 0 ? [-SX, -6.4] : [6.4, SX]
    m.box(c, d, y0, y1, 3.4, BZ, { s: 0.94, top: 0.76, back: 1 })
    m.box(c, d, y0, y1, -BZ, -3.4, { s: 0.94, top: 0.76, back: 1 }) // (the back corners, seen from the side)
    for (const px of [2.28, 3.12, 3.92, 5.78, 6.56, 7.21, 7.86]) pilaster(K, sx * px, px < 3.3 ? FZ : BZ, y0 + 0.02, y1, 0.28)
    for (const px of [3.53, 6.17]) kumbhaPanjara(K, sx * px, RZ, y0 + 0.02, y1)
  }
  // a horseshoe arch in relief over the doorway
  if (K.det > 1) m.kudu(0, 5.72, FZ, 1.9, 1.5, 0.1, { n: 12, s: 0.95 })
  // the sides: corner bays (the boxes above), recesses, a middle bay behind the compound wall
  for (const q of [1, 3]) {
    K.fr.push(q)
    m.box(-1.6, 1.6, y0, y1, SRX - 0.01, SX, { s: 0.94, top: 0.76 })
    for (const px of [1.45, 3.56, 4.9]) for (const sx of [-1, 1]) pilaster(K, sx * px, SX, y0 + 0.02, y1, 0.28)
    for (const sx of [-1, 1]) kumbhaPanjara(K, sx * 2.5, SRX, y0 + 0.02, y1)
    K.fr.pop()
  }
  m.ring(prastara(y1, st.H, st.P, st.beam), st.x, st.z)
  frieze(K, 0, st.x - 0.3, st.z + 0.015, st)
  frieze(K, 1, st.z - 0.3, st.x + 0.015, st)
  frieze(K, 3, st.z - 0.3, st.x + 0.015, st)
  kapotaKudus(K, 0, st.x - 0.4, st.z, st)
  kapotaKudus(K, 1, st.z - 0.4, st.x, st)
  kapotaKudus(K, 3, st.z - 0.4, st.x, st)
}

/** A dormer on the crown: a small vault running out of the shala, ending in a great kudu gable. */
function dormer(K, cx, y0, reach, w, h, open) {
  K.fr.push(3, cx, reach / 2)
  K.m.vault(reach / 2, y0, w, h, { ends: [0, 1], frame: 0.15, d: 0.12, finial: 0.4, eave: 0.8 })
  if (open) {
    // its opening: a dark arch inside the gable
    const pts = []
    for (let i = 0; i <= 10; i++) {
      const t = (i / 10) * Math.PI
      pts.push([Math.cos(t) * w * 0.5, y0 + Math.min(h * 0.62, h * 0.32 + Math.sin(t) * h * 0.38)])
    }
    const x = reach / 2 + 0.004
    for (let i = 0; i < pts.length - 1; i++) {
      K.dark.facing([x, y0 + 0.05, pts[i][0]], [x, pts[i][1], pts[i][0]], [x, pts[i + 1][1], pts[i + 1][0]], [x, y0 + 0.05, pts[i + 1][0]], [1, 0, 0])
    }
  }
  K.fr.pop()
}

/** The crown: a wagon vault (shala) with great gables at its ends, dormers on its faces, seven kalasams. */
function crown(K) {
  const m = K.m, y = CROWN_Y, { L, w, h } = CROWN, yv = y + 0.14
  m.box(-L + 0.12, L - 0.12, y, yv, -w + 0.06, w - 0.06, { back: 1, s: 0.8 })
  m.vault(L, yv, w, h, { frame: 0.1, d: 0.16, finial: 0.34, eave: 0.78 })
  for (const q of [0, 2]) {
    K.fr.push(q)
    dormer(K, 0, yv, w + 0.36, 0.9, 1.75, true)
    if (K.det > 1) for (const sx of [-1, 1]) dormer(K, sx * 2.95, yv, w + 0.22, 0.52, 1.1, false)
    K.fr.pop()
  }
  m.box(-L + 0.4, L - 0.4, yv + h - 0.08, yv + h + 0.1, -0.22, 0.22, { back: 1 })
  for (let i = 0; i < 7; i++) K.gold.lathe(-3.9 + i * 1.3, yv + h + 0.08, 0, KALASAM, 0.76, 16)
}

/* ── The whole tower ───────────────────────────────────────────────────── */

/**
 * The tower's meshes as arrays (Mesher.arrays), one per material: { stone,
 * stucco, dark, gold }. det 2: everything (the gate); 1: without the small
 * ornament (the distant towers). (towerWorker.js builds them off the page's
 * thread.)
 */
export function cholaTowerArrays(det, door) {
  const fr = new Frame()
  const stone = new Mesher(fr), stucco = new Mesher(fr), dark = new Mesher(fr), gold = new Mesher(fr)
  const K = { m: stone, dark, gold, fr, det }
  groundStorey(K, door)
  for (let i = 0; i < STOREYS.length - 1; i++) {
    K.m = i < STONE_STOREYS - 1 ? stone : stucco
    const st = STOREYS[i]
    hara(K, st.x, st.z, st.y + st.h + st.H, HARA[i])
    K.m = i + 1 < STONE_STOREYS ? stone : stucco
    tier(K, STOREYS[i + 1])
  }
  K.m = stucco
  crown(K)
  return { stone: stone.arrays(), stucco: stucco.arrays(), dark: dark.arrays(), gold: gold.arrays() }
}

const built = new Map()

/** The same as geometries, built here and now; once for each and shared. */
export function cholaTower(det, door) {
  const key = `${det}:${door.halfW}:${door.top}`
  if (!built.has(key)) {
    const a = cholaTowerArrays(det, door)
    built.set(key, Object.fromEntries(Object.entries(a).map(([k, v]) => [k, toGeometry(v)])))
  }
  return built.get(key)
}
