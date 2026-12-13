import { Suspense, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useGenerated, useSurface } from './materials'
import { makeCanvas, canvasTexture } from './canvasArt'
import { mouldedBlock } from './mouldings'
import { boxUV, Scatter, MODEL } from './models'
import { asFoliage } from './Outer3D'
import { WALL, DOORS_OPEN, fieldWidth } from './path'
import { LIGHT_ASSETS, LITE, aniso } from './device'
import { sunShadow } from './sunShadow'

// ── The courtyard behind the hall ────────────────────────────────────────
// Through the doors at the end of the hall: the open courtyard, in the
// morning sun, earth swept clean with a flagstone path across it, and 11 m
// away the old enclosure wall of weathered sandstone. As on the walls round
// Tamil temples, its face carries inscriptions: long panels of letters cut row
// after row, between pilasters, over a moulded plinth and under a carved
// frieze and a cornice. The letters are the old Tamil script as the Chola
// masons cut it a thousand years ago, round and looped: traced from such
// inscriptions, and laid out again here in runs, as they were cut.
//
// The middle panel is a new slab, dressed smooth, with nothing cut on it yet,
// in a carved frame of its own (SURROUND, below).
// The camera walks up to it square on, and the workspace page, laid on its
// field (World.jsx), is the next inscription: it comes up on the slab from the
// top as the visitor arrives, and becomes the page.

const HW = 59.6 // half the wall's length: it runs into the compound walls at x = ±60
const THICK = 1
const FACE = WALL.z
const FIELD_H = WALL.fieldH
const FRAME = 0.13 // the raised border round each panel
const PILASTER = 0.48
const GAP = 0.14 // plain wall either side of a pilaster
const SIDE_W = 3.3 // an inscribed panel's field
const SANDSTONE_TILE = 4 // metres of wall in one repeat of the sandstone texture

// The wall in section, from the ground up: [height, projection from the face].
// A plinth of a foot block, a plain band, a rounded moulding, a recessed neck
// and a fillet; the face; then a cornice that sweeps out and turns down at its
// edge to throw off the rain, and a low parapet with a rounded coping.
const SECTION = [
  [0, 0.36], [0.16, 0.36], [0.16, 0.28], [0.3, 0.28],
  [0.3, 0.2], [0.33, 0.245], [0.38, 0.27], [0.44, 0.275], [0.5, 0.26], [0.54, 0.22], [0.56, 0.2],
  [0.56, 0.1], [0.64, 0.1], [0.64, 0.17], [0.72, 0.17], [0.72, 0.05], [WALL.plinth, 0.05],
  [WALL.plinth, 0], [4.12, 0],
  [4.12, 0.09], [4.17, 0.17], [4.24, 0.26], [4.31, 0.33], [4.38, 0.37], [4.44, 0.36], [4.48, 0.31], [4.5, 0.24],
  [4.5, 0.05], [4.88, 0.05], [4.88, 0.1], [4.94, 0.12], [5.0, 0.1], [5.04, 0.05], [5.06, 0],
]
const FRIEZE = { y0: WALL.frieze, y1: 4.12, proj: 0.07, tile: 1.6 }

// a box in metre UVs, built where it stands
const box = (w, h, d, x, y, z) => {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed()
  boxUV(g)
  return g
}
const seeded = s => () => { s = (s * 16807) % 2147483647; return s / 2147483647 }

// The frame round the blank slab, set apart from the plain borders of the
// inscribed panels as a doorway is from the windows: a stepped architrave of
// three bands (a bead next to the field, a sunk channel with a chain of carved
// diamonds and beads in it, a broad outer fascia and its fillet), standing on
// a moulded sill on the plinth, and over it a projecting hood carried at its
// ends on two rolled brackets. Widths across the wall, in metres.
const SURROUND = { bead: 0.05, band: 0.11, fascia: 0.07, fillet: 0.025 }
const SURROUND_W = SURROUND.bead + SURROUND.band + SURROUND.fascia + SURROUND.fillet
const HOOD_OVER = 0.3 // how far the hood's drip runs past the architrave, over its brackets
const MID_EDGE = SURROUND_W + HOOD_OVER // the frame's reach either side of the field
// [height, projection] from the bottom up, on a core 0.02 deep each side of the face
const SILL = [
  [0, 0.12], [0.04, 0.12], [0.04, 0.095], [0.07, 0.095], [0.1, 0.115], [0.125, 0.12], [0.15, 0.115],
  [0.175, 0.095], [0.175, 0.06], [0.2, 0.06], [0.2, 0.085], [0.25, 0.085],
]
const HOOD = [
  [0, 0], [0, 0.05], [0.045, 0.05], [0.045, 0.07], [0.07, 0.1], [0.1, 0.135], [0.13, 0.16], [0.155, 0.17],
  [0.175, 0.165], [0.19, 0.145], [0.2, 0.12], [0.2, 0.07], [0.23, 0.07], [0.23, 0.09], [0.265, 0.09],
]

// Where the panels and pilasters stand, for a middle field `cw` wide: the
// blank slab in the middle, two inscribed panels either side of it, pilasters
// between them, and further out a pilaster every few metres of plain wall.
function wallLayout(cw) {
  const fields = [{ x: 0, w: cw, text: -1 }]
  const pilasters = []
  let edge = cw / 2 + MID_EDGE
  const order = [[1, 2], [0, 3]] // which inscription goes where: [left, right] for each ring
  for (let k = 0; k < 2; k++) {
    const pc = edge + GAP + PILASTER / 2
    pilasters.push(pc)
    const fx = pc + PILASTER / 2 + GAP + FRAME + SIDE_W / 2
    fields.push({ x: -fx, w: SIDE_W, text: order[k][0] }, { x: fx, w: SIDE_W, text: order[k][1] })
    edge = fx + SIDE_W / 2 + FRAME
  }
  let x = edge + GAP + PILASTER / 2
  for (; x < HW - 1; x += 3.9) pilasters.push(x)
  return { fields, pilasters: pilasters.flatMap(p => [p, -p]) }
}

// a piece built at the origin, moved to where it stands, in metre UVs there
const placed = (g, x, y, z) => {
  g = g.index ? g.toNonIndexed() : g
  g.clearGroups()
  g.translate(x, y, z)
  boxUV(g)
  return g
}
// a boss in the frame's channel, its axis out of the wall: `sides` 4 makes a
// diamond, more a round bead
const boss = (r0, r1, h, sides, x, y, z) => placed(new THREE.CylinderGeometry(r1, r0, h, sides).rotateX(Math.PI / 2), x, y, z + h / 2)

// A rolled bracket under each end of the hood, seen from the side: a block
// under the hood, a curve rolling back to the wall, a small drop below.
const BRACKET = (() => {
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.lineTo(0.17, 0)
  s.lineTo(0.17, -0.045)
  s.lineTo(0.15, -0.06)
  s.bezierCurveTo(0.15, -0.18, 0.065, -0.16, 0.065, -0.265)
  s.lineTo(0.085, -0.285)
  s.lineTo(0.085, -0.34)
  s.lineTo(0, -0.34)
  s.closePath()
  return s
})()
const BRACKET_W = 0.14

function surroundParts(cw) {
  const S = SURROUND, e = cw / 2
  const y0 = WALL.cy - FIELD_H / 2, y1 = WALL.cy + FIELD_H / 2
  const foot = y0 - S.bead // the sill's top: the jambs stand on it
  const parts = []
  // the bead, all round the field
  const bw = cw + 2 * S.bead
  parts.push(
    box(bw, S.bead, 0.045, 0, y1 + S.bead / 2, FACE + 0.0225),
    box(bw, S.bead, 0.045, 0, y0 - S.bead / 2, FACE + 0.0225),
    box(S.bead, FIELD_H, 0.045, -e - S.bead / 2, WALL.cy, FACE + 0.0225),
    box(S.bead, FIELD_H, 0.045, e + S.bead / 2, WALL.cy, FACE + 0.0225),
  )
  // the channel, the fascia and the fillet: over the top and down the sides
  let inner = S.bead
  for (const [w, d] of [[S.band, 0.025], [S.fascia, 0.07], [S.fillet, 0.04]]) {
    const top = y1 + inner, half = e + inner + w
    parts.push(
      box(2 * half, w, d, 0, top + w / 2, FACE + d / 2),
      box(w, top - foot, d, -(half - w / 2), (top + foot) / 2, FACE + d / 2),
      box(w, top - foot, d, half - w / 2, (top + foot) / 2, FACE + d / 2),
    )
    inner += w
  }
  // the chain in the channel: diamonds and beads in turn, a rosette at each
  // top corner, spaced evenly along each run
  const c = S.bead + S.band / 2, cx = e + c, cy = y1 + c, z = FACE + 0.025
  const STEP = 0.085
  const link = (i, x, y) => parts.push(i % 2 ? boss(0.045, 0.015, 0.028, 4, x, y, z) : boss(0.022, 0.011, 0.024, 8, x, y, z))
  for (const sx of [-1, 1]) parts.push(boss(0.05, 0.024, 0.032, 10, sx * cx, cy, z))
  const nTop = 2 * Math.round((2 * cx) / STEP / 2)
  for (let i = 1; i < nTop; i++) link(i, -cx + (i * 2 * cx) / nTop, cy)
  const run = cy - foot, nSide = Math.round(run / STEP)
  for (let j = 1; j < nSide; j++) for (const sx of [-1, 1]) link(j, sx * cx, cy - (j * run) / nSide)
  // the sill, the hood, and the brackets under the hood's ends
  const out = e + SURROUND_W
  parts.push(placed(mouldedBlock(SILL, out + 0.06, 0.02), 0, foot - SILL[SILL.length - 1][0], FACE))
  const hoodY = y1 + SURROUND_W
  const drip = Math.max(...HOOD.map(([, p]) => p))
  parts.push(placed(mouldedBlock(HOOD, out + HOOD_OVER - drip, 0.02), 0, hoodY, FACE))
  for (const sx of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(BRACKET, { depth: BRACKET_W, bevelEnabled: false, curveSegments: 8 }).rotateY(-Math.PI / 2)
    // the extrusion runs along -x from 0: set it just outside the fascia
    const x = sx < 0 ? -(out + 0.015) : out + 0.015 + BRACKET_W
    parts.push(placed(g, x, hoodY, FACE))
  }
  return parts
}

// The wall's carved parts, and the slab's frame apart from them: it is cut
// from finer stone than the coursed wall round it.
function wallGeometry(cw) {
  const { fields, pilasters } = wallLayout(cw)
  const parts = [], frame = []
  const y0 = WALL.cy - FIELD_H / 2, y1 = WALL.cy + FIELD_H / 2
  for (const f of fields) {
    // the raised border (the slab's is its frame), and a narrow step inside it
    // down to the field
    const ow = f.w + 2 * FRAME, mid = WALL.cy
    if (f.text < 0) frame.push(...surroundParts(f.w))
    else parts.push(
      box(ow, FRAME, 0.05, f.x, y1 + FRAME / 2, FACE + 0.025),
      box(ow, FRAME, 0.05, f.x, y0 - FRAME / 2, FACE + 0.025),
      box(FRAME, FIELD_H, 0.05, f.x - f.w / 2 - FRAME / 2, mid, FACE + 0.025),
      box(FRAME, FIELD_H, 0.05, f.x + f.w / 2 + FRAME / 2, mid, FACE + 0.025),
    )
    ;(f.text < 0 ? frame : parts).push(
      box(f.w, 0.022, 0.035, f.x, y1 - 0.011, FACE + 0.0175),
      box(f.w, 0.022, 0.035, f.x, y0 + 0.011, FACE + 0.0175),
      box(0.022, FIELD_H - 0.044, 0.035, f.x - f.w / 2 + 0.011, mid, FACE + 0.0175),
      box(0.022, FIELD_H - 0.044, 0.035, f.x + f.w / 2 - 0.011, mid, FACE + 0.0175),
    )
  }
  for (const x of pilasters) {
    const top = WALL.frieze, foot = WALL.plinth
    parts.push(
      box(PILASTER + 0.1, 0.24, 0.17, x, foot + 0.12, FACE + 0.085), // base
      box(PILASTER, top - foot - 0.46, 0.12, x, (foot + 0.24 + top - 0.22) / 2, FACE + 0.06), // shaft
      box(PILASTER + 0.05, 0.1, 0.145, x, top - 0.17, FACE + 0.0725), // capital: a band
      box(PILASTER + 0.14, 0.12, 0.19, x, top - 0.06, FACE + 0.095), //   and a block over it
    )
  }
  return { geometry: mergeGeometries(parts), frame: mergeGeometries(frame), fields }
}

// ── Inscriptions ─────────────────────────────────────────────────────────
// Cut as old inscriptions are: the letters run on without spaces, row after
// row, from one edge of the panel to the other. No typeface has the old
// letters, so they come as a picture: the letters of the four panels, traced
// from Chola-period inscriptions (the shapes of the cuts only) and laid out
// again in runs, as they were cut, eight rows to a panel. It is a mask: the
// depth of the cut, 0 to 1, in its alpha; the panels in a 2 by 2 grid.
const PANELS = 4
const LETTERS = `${import.meta.env.BASE_URL}textures/inscriptions${LIGHT_ASSETS ? '_s' : ''}.webp`
const loadImage = url => new Promise((resolve, reject) => {
  const im = new Image()
  im.onload = () => resolve(im)
  im.onerror = reject
  im.src = url
})

// the sandstone, drawn on a canvas at `ppm` pixels per metre, as on the wall
function stoneGround(g, img, W, H, ppm, ox = 0) {
  const pat = g.createPattern(img, 'repeat')
  const k = (ppm * SANDSTONE_TILE) / (img.width || 1024)
  pat.setTransform(new DOMMatrix([k, 0, 0, k, -ox * ppm, 0]))
  g.fillStyle = pat
  g.fillRect(0, 0, W, H)
}

// panel `i`, with its letters cut in it once `letters` (the mask) has come
// (`tint`: a scratch canvas of the panel's size)
function paintInscription(canvas, img, letters, i, tint) {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height
  const ppm = W / SIDE_W
  stoneGround(g, img, W, H, ppm, (i + 1) * 1.37)
  // the panel was dressed smoother than the blocks round it, and has weathered
  // a little redder
  g.fillStyle = 'rgba(150, 92, 58, 0.1)'; g.fillRect(0, 0, W, H)
  if (!letters) return
  const cw = letters.width / 2, ch = letters.height / 2
  const sx = (i % 2) * cw, sy = Math.floor(i / 2) * ch
  // The cut, lit from above: shade on its upper wall, a lit lip along its
  // lower edge, the hollow between. Each is the mask, tinted, and laid on
  // with its offset.
  const t = tint.getContext('2d')
  const cut = (color, dx, dy) => {
    t.globalCompositeOperation = 'source-over'
    t.clearRect(0, 0, W, H)
    t.drawImage(letters, sx, sy, cw, ch, 0, 0, W, H)
    t.globalCompositeOperation = 'source-in'
    t.fillStyle = color
    t.fillRect(0, 0, W, H)
    g.drawImage(tint, dx, dy)
  }
  const d = W / 680
  cut('rgba(255, 234, 200, 0.52)', d * 0.8, d * 1.15)
  cut('rgba(30, 18, 10, 0.55)', -d * 0.5, -d * 0.8)
  cut('rgba(72, 45, 28, 0.9)', 0, 0)
  // a few chips out of the face, dark with grime
  const rnd = seeded(i * 7919 + 17)
  for (let k = 0; k < 12; k++) {
    const x = rnd() * W, y = rnd() * H, rr = W * (0.003 + rnd() * 0.006)
    g.fillStyle = `rgba(60, 40, 26, ${0.18 + rnd() * 0.22})`
    g.beginPath(); g.ellipse(x, y, rr, rr * (0.5 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2); g.fill()
  }
}

// ── The carved frieze: a running scroll with a rosette in each turn ──────
function paintFrieze(canvas, img) {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height
  const ppm = W / FRIEZE.tile
  stoneGround(g, img, W, H, ppm, 0.7)
  g.fillStyle = 'rgba(255, 236, 205, 0.08)'; g.fillRect(0, 0, W, H)
  // carved in relief: lit from above left, so a light edge up and left and a
  // shadow down and right of everything that stands proud
  const relief = (path, lw = 0) => {
    for (const [dx, dy, style] of [[3, 4, 'rgba(46, 28, 16, 0.55)'], [-2, -2, 'rgba(255, 232, 196, 0.32)'], [0, 0, null]]) {
      g.save(); g.translate(dx, dy)
      path()
      if (lw) { g.lineWidth = lw; g.strokeStyle = style || 'rgba(205, 160, 112, 0.5)'; g.stroke() } else { g.fillStyle = style || 'rgba(200, 154, 106, 0.45)'; g.fill() }
      g.restore()
    }
  }
  const band = H * 0.085
  relief(() => { g.beginPath(); g.rect(0, 0, W, band) })
  relief(() => { g.beginPath(); g.rect(0, H - band, W, band) })
  const cells = 4, cw = W / cells, cy = H / 2, R = (H - 2 * band) * 0.36
  // the stem winding between the medallions
  relief(() => {
    g.beginPath()
    for (let x = -10; x <= W + 10; x += 4) {
      const y = cy + Math.sin(((x + cw / 2) / cw) * Math.PI) * R * 0.95
      if (x < -6) g.moveTo(x, y); else g.lineTo(x, y)
    }
  }, H * 0.05)
  for (let i = 0; i < cells; i++) {
    const cx = cw * (i + 0.5)
    relief(() => { g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2) })
    relief(() => { g.beginPath(); g.arc(cx, cy, R * 0.8, 0, Math.PI * 2) }, H * 0.018)
    // an eight-petalled rosette
    for (let p = 0; p < 8; p++) {
      const a = (p / 8) * Math.PI * 2
      relief(() => {
        g.beginPath()
        g.ellipse(cx + Math.cos(a) * R * 0.4, cy + Math.sin(a) * R * 0.4, R * 0.34, R * 0.14, a, 0, Math.PI * 2)
      })
    }
    relief(() => { g.beginPath(); g.arc(cx, cy, R * 0.16, 0, Math.PI * 2) })
    // leaves curling off the stem between the medallions
    for (const s of [-1, 1]) {
      const lx = cx + cw / 2, ly = cy + s * R * 0.7
      relief(() => { g.beginPath(); g.ellipse(lx, ly, R * 0.42, R * 0.16, s * 0.6, 0, Math.PI * 2) })
    }
  }
}

// ── The blank slab: the wall's sandstone, fine, dressed smooth ───────────
// (the material's colour is set so that, under the open sky, it comes out the
// colour of the workspace page's ground, workspace.css .wsp-page-bg: the page
// laid on it is its face)
function slabTexture() {
  const S = 512, c = makeCanvas(S, S), g = c.getContext('2d')
  g.fillStyle = '#fff2d6'; g.fillRect(0, 0, S, S)
  const rnd = seeded(23)
  // soft clouds in the stone, drawn three times over so the tile repeats seamlessly
  for (let i = 0; i < 40; i++) {
    const x = rnd() * S, y = rnd() * S, r = S * (0.08 + rnd() * 0.2)
    const tone = rnd() > 0.5 ? '255,250,240' : '200,180,150'
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
      gr.addColorStop(0, `rgba(${tone},0.07)`); gr.addColorStop(1, `rgba(${tone},0)`)
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r)
    }
  }
  // the fine grain of the sand
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(150,120,85,0.16)' : 'rgba(255,252,244,0.22)'
    g.fillRect(rnd() * S, rnd() * S, 1, 1)
  }
  const t = canvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

// The frame's stone: the slab's, worked less finely, with the grain of the
// wall's sandstone and none of its joints. A metre to the tile, seamless.
function frameTexture() {
  const S = 512, c = makeCanvas(S, S), g = c.getContext('2d')
  g.fillStyle = '#fff2d6'; g.fillRect(0, 0, S, S)
  const rnd = seeded(71)
  const wrap = draw => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) draw(ox, oy) }
  // clouds, and a few warmer stains
  for (let i = 0; i < 46; i++) {
    const x = rnd() * S, y = rnd() * S, r = S * (0.06 + rnd() * 0.22)
    const tone = rnd() > 0.55 ? '255,250,240' : rnd() > 0.4 ? '170,120,80' : '205,185,155'
    wrap((ox, oy) => {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
      gr.addColorStop(0, `rgba(${tone},0.1)`); gr.addColorStop(1, `rgba(${tone},0)`)
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r)
    })
  }
  // the bedding: faint level streaks
  for (let i = 0; i < 70; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(160,120,80,0.05)' : 'rgba(255,248,232,0.06)'
    g.fillRect(0, rnd() * S, S, 1 + rnd() * 3)
  }
  // grain
  for (let i = 0; i < 14000; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(140,105,70,0.2)' : 'rgba(255,252,244,0.24)'
    g.fillRect(rnd() * S, rnd() * S, 1, 1)
  }
  // small pits, lit along their lower lip
  for (let i = 0; i < 150; i++) {
    const x = rnd() * S, y = rnd() * S, r = 0.8 + rnd() * rnd() * 3.2
    wrap((ox, oy) => {
      g.fillStyle = 'rgba(255,248,230,0.45)'
      g.beginPath(); g.arc(x + ox, y + oy + r * 0.45, r, 0, Math.PI * 2); g.fill()
      g.fillStyle = 'rgba(85,55,30,0.6)'
      g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill()
    })
  }
  const t = canvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = aniso(8)
  return t
}

function shadeTexture(stops) {
  // a vertical gradient (an alpha map): `stops` as [offset, alpha]
  const c = makeCanvas(4, 128), g = c.getContext('2d')
  const gr = g.createLinearGradient(0, 0, 0, 128)
  for (const [o, a] of stops) gr.addColorStop(o, `rgb(${Math.round(a * 255)},${Math.round(a * 255)},${Math.round(a * 255)})`)
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128)
  return canvasTexture(c, false)
}

function Wall({ sandstone }) {
  const { size } = useThree()
  // the middle field: the page's rectangle (path.js, framePanel) and a margin;
  // on a tall screen, where the page is not laid on it (path.js: lightMode), as on a wide one
  const cw = Math.round(fieldWidth(size.width / size.height) * 100) / 100
  const body = useMemo(() => mouldedBlock(SECTION, HW, THICK / 2), [])
  const { geometry, frame, fields } = useMemo(() => wallGeometry(cw), [cw])
  useEffect(() => () => { geometry.dispose(); frame.dispose() }, [geometry, frame])
  useEffect(() => () => body.dispose(), [body])

  const img = sandstone.map.image
  // the inscribed panels
  const res = LITE ? 640 : 1024
  const panels = useMemo(() => Array.from({ length: PANELS }, () => makeCanvas(res, Math.round((res * FIELD_H) / SIDE_W))), [res])
  const panelMats = useMemo(() => panels.map(c => {
    const map = canvasTexture(c)
    map.anisotropy = aniso(8)
    const normalMap = sandstone.normalMap.clone()
    normalMap.repeat.set(SIDE_W / SANDSTONE_TILE, FIELD_H / SANDSTONE_TILE)
    normalMap.offset.set(0, 1 - FIELD_H / SANDSTONE_TILE)
    normalMap.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.5, 0.5), color: '#f8ead8', roughness: 0.88, envMapIntensity: 0.45 })
  }), [panels, sandstone])
  // the frieze
  const friezeCanvas = useMemo(() => makeCanvas(LITE ? 512 : 1024, LITE ? 128 : 256), [])
  const friezeMat = useMemo(() => {
    const map = canvasTexture(friezeCanvas)
    map.wrapS = THREE.RepeatWrapping
    map.repeat.set((2 * HW) / FRIEZE.tile, 1)
    map.anisotropy = aniso(8)
    return new THREE.MeshStandardMaterial({ map, color: '#f0dcc4', roughness: 0.9, envMapIntensity: 0.45 })
  }, [friezeCanvas])
  useEffect(() => {
    if (!img) return
    let alive = true
    const paint = letters => {
      if (!alive) return
      const tint = letters && makeCanvas(panels[0].width, panels[0].height)
      panels.forEach((c, i) => { paintInscription(c, img, letters, i, tint); panelMats[i].map.needsUpdate = true })
    }
    // the stone at once, the letters cut in it as soon as they have come
    paint(null)
    paintFrieze(friezeCanvas, img)
    friezeMat.map.needsUpdate = true
    loadImage(LETTERS).then(paint, () => {})
    return () => { alive = false }
  }, [img, panels, panelMats, friezeCanvas, friezeMat])
  useEffect(() => () => { panelMats.forEach(m => { m.map.dispose(); m.normalMap.dispose(); m.dispose() }); friezeMat.map.dispose(); friezeMat.dispose() }, [panelMats, friezeMat])

  // the blank slab
  const slab = useMemo(() => new THREE.MeshStandardMaterial({ map: slabTexture(), color: new THREE.Color(0.87, 0.55, 0.32), roughness: 0.88, envMapIntensity: 0.4 }), [])
  useEffect(() => {
    slab.map.repeat.set(cw / 1.2, FIELD_H / 1.2)
  }, [slab, cw])
  // its frame, between the slab and the coursed wall in tone (metre UVs)
  const frameMat = useMemo(() => new THREE.MeshStandardMaterial({
    map: frameTexture(), color: new THREE.Color(0.6, 0.3, 0.14), roughness: 0.88, envMapIntensity: 0.4,
  }), [])
  useEffect(() => () => { frameMat.map.dispose(); frameMat.dispose() }, [frameMat])

  // without shadow maps, the cornice's shade over the frieze is painted on
  const shade = useMemo(() => (LITE ? new THREE.MeshBasicMaterial({
    color: '#000', alphaMap: shadeTexture([[0, 0.55], [0.55, 0.3], [1, 0]]), transparent: true, opacity: 0.5, depthWrite: false,
  }) : null), [])

  return (
    <group>
      <mesh geometry={body} material={sandstone} position={[0, 0, FACE - THICK / 2]} castShadow receiveShadow />
      <mesh geometry={geometry} material={sandstone} castShadow receiveShadow />
      <mesh geometry={frame} material={frameMat} castShadow receiveShadow />
      <mesh material={friezeMat} position={[0, (FRIEZE.y0 + FRIEZE.y1) / 2, FACE + FRIEZE.proj / 2]} receiveShadow>
        <boxGeometry args={[2 * HW, FRIEZE.y1 - FRIEZE.y0, FRIEZE.proj]} />
      </mesh>
      {fields.map(f => (
        <mesh key={f.text} material={f.text < 0 ? slab : panelMats[f.text]} position={[f.x, WALL.cy, FACE + 0.02]} receiveShadow>
          <planeGeometry args={[f.w, FIELD_H]} />
        </mesh>
      ))}
      {shade && (
        <mesh material={shade} position={[0, 3.66, FACE + FRIEZE.proj + 0.004]}>
          <planeGeometry args={[2 * HW, 0.92]} />
        </mesh>
      )}
    </group>
  )
}

// ── The ground ───────────────────────────────────────────────────────────
// A paved path from the doors to the wall, in the same weathered stone tiles
// as the forecourt at the gate, a paved strip along the wall's foot, kerbs of
// sandstone along their edges, and swept earth round them.
const PATH = { w: 4.2, z0: -50, z1: FACE + 2.4 }
const FOOT = { w: 60, z0: FACE + 2.4, z1: FACE + 0.36 }
const PAVING_TILE = 2.4 // metres of paving in one repeat of its texture
function Ground({ sandstone }) {
  const pathLen = PATH.z0 - PATH.z1
  const flags = useSurface('granite_tile_04', [PATH.w / PAVING_TILE, pathLen / PAVING_TILE], { color: '#f4e6d2', roughness: 0.9 })
  const footFlags = useSurface('granite_tile_04', [FOOT.w / PAVING_TILE, (FOOT.z0 - FOOT.z1) / PAVING_TILE], { color: '#f4e6d2', roughness: 0.9 })
  const kerbs = useMemo(() => mergeGeometries([
    box(0.16, 0.06, pathLen, -PATH.w / 2 - 0.08, 0.03, (PATH.z0 + PATH.z1) / 2),
    box(0.16, 0.06, pathLen, PATH.w / 2 + 0.08, 0.03, (PATH.z0 + PATH.z1) / 2),
    box(FOOT.w / 2 - PATH.w / 2 - 0.16, 0.06, 0.16, -(FOOT.w / 4 + PATH.w / 4 + 0.08), 0.03, FOOT.z0 + 0.08),
    box(FOOT.w / 2 - PATH.w / 2 - 0.16, 0.06, 0.16, FOOT.w / 4 + PATH.w / 4 + 0.08, 0.03, FOOT.z0 + 0.08),
  ]), [pathLen])
  useEffect(() => () => kerbs.dispose(), [kerbs])
  // the soft dark where the plinth meets the paving
  const contact = useMemo(() => new THREE.MeshBasicMaterial({
    color: '#000', alphaMap: shadeTexture([[0, 0.7], [1, 0]]), transparent: true, opacity: 0.42, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4,
  }), [])
  return (
    <group>
      <mesh material={flags} rotation-x={-Math.PI / 2} position={[0, 0.012, (PATH.z0 + PATH.z1) / 2]} receiveShadow>
        <planeGeometry args={[PATH.w, pathLen]} />
      </mesh>
      <mesh material={footFlags} rotation-x={-Math.PI / 2} position={[0, 0.012, (FOOT.z0 + FOOT.z1) / 2]} receiveShadow>
        <planeGeometry args={[FOOT.w, FOOT.z0 - FOOT.z1]} />
      </mesh>
      <mesh geometry={kerbs} material={sandstone} castShadow receiveShadow />
      <mesh material={contact} rotation-x={-Math.PI / 2} position={[0, 0.016, FOOT.z1 + 0.35]}>
        <planeGeometry args={[FOOT.w, 0.7]} />
      </mesh>
    </group>
  )
}

// ── Trees: palms and a spreading tree over the wall, frangipani in the court
const PALMS = [
  { position: [-12.5, 0, -67], rotationY: 0.7, scale: 2.3 },
  { position: [-4.5, 0, -71], rotationY: 2.1, scale: 2.5 },
  { position: [6.5, 0, -68.5], rotationY: 4.0, scale: 2.2 },
  { position: [15, 0, -72], rotationY: 5.1, scale: 2.6 },
  { position: [23, 0, -66.5], rotationY: 1.3, scale: 2.3 },
  { position: [-22, 0, -70], rotationY: 3.3, scale: 2.4 },
]
const BUSHES = [
  { position: [-7.4, 0, -52.6], rotationY: 0.4, scale: 1.55 },
  { position: [7.9, 0, -53.3], rotationY: 2.2, scale: 1.4 },
  { position: [-14, 0, -57.8], rotationY: 4.1, scale: 1.7 },
  { position: [14.6, 0, -57.2], rotationY: 1.2, scale: 1.6 },
]
const SHADE_TREES = [{ position: [-9.5, 0, -66.5], rotationY: 1.1, scale: 1 }, { position: [11.5, 0, -69], rotationY: 3.7, scale: 0.86 }]

export default function Courtyard({ rail }) {
  const sandstone = useGenerated('sandstone', [1 / SANDSTONE_TILE, 1 / SANDSTONE_TILE], { color: '#f2e2cc', roughness: 0.9, envMapIntensity: 0.45 })
  // drawn only once the doors begin to open (its shaders are compiled ahead,
  // with the hall's: World.jsx)
  const group = useRef()
  useFrame(() => {
    const v = rail.smooth > DOORS_OPEN[0] - 0.12
    if (group.current.visible !== v) { group.current.visible = v; sunShadow.stale = true }
  })
  return (
    <group ref={group}>
      <Wall sandstone={sandstone} />
      <Ground sandstone={sandstone} />
      <Scatter url={MODEL.palm} items={LITE ? PALMS.filter((_, i) => i % 2 === 0) : PALMS} height={6.3} tweak={asFoliage} />
      <Scatter url={MODEL.frangipani} items={BUSHES} height={1.85} tweak={asFoliage} />
      {!LITE && <Suspense fallback={null}><Scatter url={MODEL.tree2} items={SHADE_TREES} height={14} tweak={asFoliage} /></Suspense>}
    </group>
  )
}
