import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { makeCanvas, canvasTexture } from './canvasArt'
import { STAND, STAND_OPEN, span } from './path'
import { useTeak } from './materials'
import { woodPiece } from './Door'
import { boxUV } from './models'
import { aniso } from './device'

// A palm-leaf manuscript (ஓலைச்சுவடி) on a scholar's reading stand in the
// hall: a plain teak lectern with a shelf, a second manuscript tied shut on
// it, and the iron stylus that cut the letters laid by the leaves. Ten leaves
// of the Tirukkural lie between two wooden covers on the sloping board, a cord
// through one string hole and wound round the bundle. As the visitor comes up
// to it (STAND_OPEN) the cord slips off, the top cover swings away about the
// cord, and the leaves fan out from under the first, which holds verse 1. The
// leaves' fibres, stains and incised, soot-filled letters and the covers are
// painted on canvases once.

// ── Sizes (metres) ───────────────────────────────────────────────────────
const LEAF = { l: 0.6, w: 0.056, t: 0.0014, gap: 0.0017, r: 0.016, hole: 0.0036, holeX: 0.205 }
const COVER = { l: 0.62, w: 0.064, t: 0.0095 }
const N = 10 // leaves
const STEP = 0.062 // fan angle between leaves (radians)
const { board: B } = STAND
const CLOTH = B.t + 0.0004 // where the bottom cover lies on the board
const BUNDLE = { x: 0.01, z: 0.115 } // the closed bundle's middle on the board
const PIVOT = new THREE.Vector3(BUNDLE.x - LEAF.holeX, 0, BUNDLE.z) // the cord's hole: the fan turns about it
const leafY = i => CLOTH + COVER.t + 0.0002 + (N - 1 - i) * LEAF.gap // leaf 0 on top
const coverY = CLOTH + COVER.t + N * LEAF.gap
// where the top cover is laid once it is taken off: on the board, in front
// of the leaves and clear of the cord and the stylus (offsets from the pivot)
const COVER_REST = { x: 0.035, z: 0.078 }

// The first chapter of the Tirukkural on the first leaf and the second
// chapter running on, as a scribe would copy them, each couplet numbered in
// Tamil numerals.
const KURAL = [
  'அகர முதல எழுத்தெல்லாம் ஆதி / பகவன் முதற்றே உலகு',
  'கற்றதனால் ஆய பயனென்கொல் வாலறிவன் / நற்றாள் தொழாஅர் எனின்',
  'மலர்மிசை ஏகினான் மாணடி சேர்ந்தார் / நிலமிசை நீடுவாழ் வார்',
  'வேண்டுதல் வேண்டாமை இலானடி சேர்ந்தார்க்கு / யாண்டும் இடும்பை இல',
  'இருள்சேர் இருவினையும் சேரா இறைவன் / பொருள்சேர் புகழ்புரிந்தார் மாட்டு',
  'பொறிவாயில் ஐந்தவித்தான் பொய்தீர் ஒழுக்க / நெறிநின்றார் நீடுவாழ் வார்',
  'தனக்குவமை இல்லாதான் தாள்சேர்ந்தார்க் கல்லால் / மனக்கவலை மாற்றல் அரிது',
  'அறவாழி அந்தணன் தாள்சேர்ந்தார்க் கல்லால் / பிறவாழி நீந்தல் அரிது',
  'கோளில் பொறியின் குணமிலவே எண்குணத்தான் / தாளை வணங்காத் தலை',
  'பிறவிப் பெருங்கடல் நீந்துவர் நீந்தார் / இறைவன் அடிசேரா தார்',
  'வான்நின்று உலகம் வழங்கி வருதலான் / தான்அமிழ்தம் என்றுணரற் பாற்று',
  'துப்பார்க்குத் துப்பாய துப்பாக்கித் துப்பார்க்குத் / துப்பாய தூஉம் மழை',
  'விண்இன்று பொய்ப்பின் விரிநீர் வியனுலகத்து / உள்நின்று உடற்றும் பசி',
  'ஏரின் உழாஅர் உழவர் புயலென்னும் / வாரி வளங்குன்றிக் கால்',
  'கெடுப்பதூஉம் கெட்டார்க்குச் சார்வாய்மற் றாங்கே / எடுப்பதூஉம் எல்லாம் மழை',
  'விசும்பின் துளிவீழின் அல்லால்மற் றாங்கே / பசும்புல் தலைகாண்பு அரிது',
  'நெடுங்கடலும் தன்நீர்மை குன்றும் தடிந்தெழிலி / தான்நல்கா தாகி விடின்',
  'சிறப்பொடு பூசனை செல்லாது வானம் / வறக்குமேல் வானோர்க்கும் ஈண்டு',
  'தானம் தவம்இரண்டும் தங்கா வியனுலகம் / வானம் வழங்கா தெனின்',
  'நீரின்று அமையாது உலகெனின் யார்யார்க்கும் / வானின்று அமையாது ஒழுக்கு',
]
const DIGITS = ['', '௧', '௨', '௩', '௪', '௫', '௬', '௭', '௮', '௯']
const tamilNumber = n => (n >= 10 ? `${n >= 20 ? DIGITS[Math.floor(n / 10)] : ''}௰${DIGITS[n % 10]}` : DIGITS[n])

// a small seeded random, so the leaves look the same on every visit
function seeded(seed) {
  let s = seed >>> 0 || 1
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
}
const INK_FONT = '"Noto Sans Tamil", "Noto Serif Tamil", "Nirmala UI", sans-serif'

// ── The leaves' canvas: one row per leaf ─────────────────────────────────
function paintLeaf(g, W, H, rand) {
  const base = g.createLinearGradient(0, 0, 0, H)
  base.addColorStop(0, '#a27b48'); base.addColorStop(0.1, '#c9a872'); base.addColorStop(0.5, '#dcc18e')
  base.addColorStop(0.9, '#c8a56f'); base.addColorStop(1, '#9f7845')
  g.fillStyle = base; g.fillRect(0, 0, W, H)
  // the tone wanders along the leaf
  for (let i = 0; i < 9; i++) {
    const x = rand() * W, y = rand() * H, r = H * (1.2 + rand() * 3)
    const dark = rand() < 0.6
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, dark ? `rgba(122, 82, 34, ${0.05 + rand() * 0.09})` : `rgba(255, 238, 196, ${0.05 + rand() * 0.07})`)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad; g.fillRect(0, 0, W, H)
  }
  // fibres along its length
  for (let i = 0; i < 150; i++) {
    const y = rand() * H, a = 0.03 + rand() * 0.11, dark = rand() < 0.62
    g.strokeStyle = dark ? `rgba(104, 68, 28, ${a})` : `rgba(255, 245, 216, ${a})`
    g.lineWidth = (0.5 + rand() * 1.3) * (H / 192)
    const x0 = rand() * W * 0.4, x1 = x0 + W * (0.3 + rand() * 0.7)
    g.beginPath(); g.moveTo(x0, y)
    g.bezierCurveTo(x0 + (x1 - x0) / 3, y + (rand() - 0.5) * 3, x0 + (2 * (x1 - x0)) / 3, y + (rand() - 0.5) * 3, x1, y + (rand() - 0.5) * 2)
    g.stroke()
  }
  // browner ends, from handling
  for (const [x0, x1] of [[0, W * 0.08], [W, W * 0.92]]) {
    const grad = g.createLinearGradient(x0, 0, x1, 0)
    grad.addColorStop(0, 'rgba(86, 52, 18, 0.5)'); grad.addColorStop(1, 'rgba(86, 52, 18, 0)')
    g.fillStyle = grad; g.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), H)
  }
  // foxing: small dark spots, a few faint water marks
  for (let i = 0; i < 16; i++) {
    const x = rand() * W, y = rand() * H, r = (0.6 + rand() * 2.6) * (H / 192)
    g.fillStyle = `rgba(70, 40, 14, ${0.12 + rand() * 0.3})`
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill()
  }
  for (let i = 0; i < 2; i++) {
    const x = rand() * W, y = rand() * H, r = H * (0.25 + rand() * 0.4)
    g.strokeStyle = `rgba(110, 72, 30, ${0.08 + rand() * 0.06})`; g.lineWidth = 1.2 * (H / 192)
    g.beginPath(); g.ellipse(x, y, r * 1.6, r, 0, 0, Math.PI * 2); g.stroke()
  }
  // worn, darker rims round the string holes
  for (const u of [0.5 - LEAF.holeX / LEAF.l, 0.5 + LEAF.holeX / LEAF.l]) {
    const grad = g.createRadialGradient(u * W, H / 2, 0, u * W, H / 2, H * 0.17)
    grad.addColorStop(0, 'rgba(60, 34, 12, 0.7)'); grad.addColorStop(1, 'rgba(60, 34, 12, 0)')
    g.fillStyle = grad; g.fillRect(u * W - H * 0.2, H * 0.3, H * 0.4, H * 0.4)
  }
}

// Words flowed along the leaf's lines, round the two string holes; '/' ends a
// line. Each word is incised: a pale lip under the groove, soot in it.
function inscribe(g, W, H, rand, words, lines, size) {
  const holes = [0.5 - LEAF.holeX / LEAF.l, 0.5 + LEAF.holeX / LEAF.l].map(u => u * W)
  const clear = H * 0.34
  const segs = [[W * 0.045, holes[0] - clear], [holes[0] + clear, holes[1] - clear], [holes[1] + clear, W * 0.965]]
  const ys = Array.from({ length: lines }, (_, i) => H * (lines === 2 ? 0.33 + i * 0.36 : 0.24 + i * 0.26))
  g.font = `500 ${size}px ${INK_FONT}`
  g.textBaseline = 'middle'
  const space = size * 0.32
  let li = 0, si = 0, x = segs[0][0]
  const next = () => { si++; if (si >= segs.length) { si = 0; li++ } x = segs[si][0] }
  for (const w of words) {
    if (li >= lines) break
    if (w === '/') { si = segs.length - 1; next(); continue }
    const ww = g.measureText(w).width
    let guard = 0
    while (li < lines && x + ww > segs[si][1] && guard++ < 6) next()
    if (li >= lines) break
    const y = ys[li] + (rand() - 0.5) * size * 0.06
    g.save(); g.translate(x, y); g.rotate((rand() - 0.5) * 0.018)
    g.fillStyle = 'rgba(255, 240, 205, 0.32)'; g.fillText(w, size * 0.02, size * 0.045)
    g.fillStyle = `rgba(32, 20, 9, ${0.8 + rand() * 0.15})`; g.fillText(w, 0, 0)
    g.restore()
    x += ww + space
  }
}

// The first leaf carries verse 1 alone, as a title: its two lines set
// between the string holes and centred there, as large as they fit, so the
// verse begins after the hole and nothing stands outside it.
function inscribeTitle(g, W, H, rand, lines, size) {
  const holes = [0.5 - LEAF.holeX / LEAF.l, 0.5 + LEAF.holeX / LEAF.l].map(u => u * W)
  const clear = H * 0.42
  const x0 = holes[0] + clear, x1 = holes[1] - clear
  g.textBaseline = 'middle'
  let s = size
  for (let k = 0; k < 12; k++) {
    g.font = `500 ${s}px ${INK_FONT}`
    if (Math.max(...lines.map(l => g.measureText(l).width)) <= (x1 - x0) * 0.96) break
    s *= 0.94
  }
  const ys = lines.map((_, i) => H * (0.33 + i * 0.36))
  lines.forEach((l, i) => {
    const w = g.measureText(l).width
    const x = (x0 + x1) / 2 - w / 2, y = ys[i] + (rand() - 0.5) * s * 0.05
    g.save(); g.translate(x, y); g.rotate((rand() - 0.5) * 0.01)
    g.fillStyle = 'rgba(255, 240, 205, 0.32)'; g.fillText(l, s * 0.02, s * 0.045)
    g.fillStyle = 'rgba(32, 20, 9, 0.9)'; g.fillText(l, 0, 0)
    g.restore()
  })
}

function leafAtlas(W) {
  const rowH = Math.round(W * LEAF.w / LEAF.l)
  const c = makeCanvas(W, rowH * N), g = c.getContext('2d')
  // the running text for leaves 1…N-1: couplets 2 onwards, numbered
  const run = KURAL.slice(1).flatMap((k, i) => [...k.replace(' / ', ' ').split(' '), tamilNumber(i + 2)])
  let at = 0
  for (let i = 0; i < N; i++) {
    const rand = seeded(17 + i * 101)
    g.save(); g.translate(0, i * rowH)
    g.beginPath(); g.rect(0, 0, W, rowH); g.clip()
    paintLeaf(g, W, rowH, rand)
    // the leaf's number in the margin, as scribes kept their place (the
    // title leaf on top is left clean)
    if (i > 0) {
      g.save(); g.translate(W * 0.022, rowH / 2); g.rotate(-Math.PI / 2)
      g.font = `500 ${rowH * 0.17}px ${INK_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillStyle = 'rgba(40, 24, 10, 0.75)'; g.fillText(tamilNumber(i + 1), 0, 0)
      g.restore()
    }
    g.textAlign = 'left'
    if (i === 0) {
      const [l1, l2] = KURAL[0].split(' / ')
      inscribeTitle(g, W, rowH, rand, [l1, `${l2} ${tamilNumber(1)}`], rowH * 0.25)
    } else {
      const words = run.slice(at, at + 40)
      inscribe(g, W, rowH, rand, words, 3, rowH * 0.18)
      // as many words as fitted: measure again to know where the next leaf goes on
      at += fittedCount(g, W, rowH, words, 3, rowH * 0.18)
      if (at >= run.length) at = 0
    }
    g.restore()
  }
  return { canvas: c, rowH }
}

// how many words of `words` inscribe() places in `lines` lines
function fittedCount(g, W, H, words, lines, size) {
  const holes = [0.5 - LEAF.holeX / LEAF.l, 0.5 + LEAF.holeX / LEAF.l].map(u => u * W)
  const clear = H * 0.34
  const segs = [[W * 0.045, holes[0] - clear], [holes[0] + clear, holes[1] - clear], [holes[1] + clear, W * 0.965]]
  g.font = `500 ${size}px ${INK_FONT}`
  const space = size * 0.32
  let li = 0, si = 0, x = segs[0][0], n = 0
  for (const w of words) {
    const ww = g.measureText(w).width
    let guard = 0
    while (li < lines && x + ww > segs[si][1] && guard++ < 6) { si++; if (si >= segs.length) { si = 0; li++ } x = segs[si][0] }
    if (li >= lines) break
    x += ww + space; n++
  }
  return n
}

// ── Wood ─────────────────────────────────────────────────────────────────
function woodCanvas(W, H, seed, { base, dark, light, border = false }) {
  const c = makeCanvas(W, H), g = c.getContext('2d'), rand = seeded(seed)
  g.fillStyle = base; g.fillRect(0, 0, W, H)
  // grain: long wavy lines along the length, some darker, some lighter
  const n = Math.round(H / 2.2)
  for (let i = 0; i < n; i++) {
    const y = (i / n) * H + rand() * 2, a = 0.05 + rand() * 0.22
    g.strokeStyle = rand() < 0.65 ? `rgba(${dark}, ${a})` : `rgba(${light}, ${a * 0.7})`
    g.lineWidth = 0.6 + rand() * 1.8
    const f = 0.004 + rand() * 0.01, ph = rand() * 6, amp = 1 + rand() * 3
    g.beginPath()
    for (let x = 0; x <= W; x += 16) g.lineTo(x, y + Math.sin(x * f + ph) * amp)
    g.stroke()
  }
  // pores
  for (let i = 0; i < W * H / 900; i++) {
    g.fillStyle = `rgba(${dark}, ${0.15 + rand() * 0.25})`
    g.fillRect(rand() * W, rand() * H, 2 + rand() * 6, 0.8)
  }
  if (border) {
    // an incised double border and a small rosette, as on old covers
    const inset = H * 0.16
    for (const [d, col] of [[0, `rgba(${dark}, 0.75)`], [1.5, `rgba(${light}, 0.35)`]]) {
      g.strokeStyle = col; g.lineWidth = 2
      g.strokeRect(inset + d, inset + d, W - 2 * inset, H - 2 * inset)
      g.strokeRect(inset * 1.6 + d, inset * 1.6 + d, W - 3.2 * inset, H - 3.2 * inset)
    }
    const cx = W / 2, cy = H / 2, r = H * 0.2
    g.strokeStyle = `rgba(${dark}, 0.7)`; g.lineWidth = 2
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      g.beginPath(); g.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.5, r * 0.2, a, 0, Math.PI * 2); g.stroke()
    }
    g.beginPath(); g.arc(cx, cy, r * 0.2, 0, Math.PI * 2); g.stroke()
  }
  return c
}

// Soft contact shadow: a rounded shape (`round` 0 = box, 1 = ellipse) blurred
// to nothing at the canvas's edge; laid on the floor under what stands there.
function softShadowCanvas(round = 0) {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d')
  const pad = S * 0.2, w = S - 2 * pad, r = (w / 2) * Math.max(0.12, round)
  g.shadowColor = 'rgba(0,0,0,1)'; g.shadowBlur = S * 0.11; g.shadowOffsetX = S * 4
  g.fillStyle = '#000'
  const x = pad - S * 4, y = pad
  g.beginPath()
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + w, r); g.arcTo(x + w, y + w, x, y + w, r)
  g.arcTo(x, y + w, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill()
  return c
}

// A soft shadow for one leaf on the cloth: a blurred rounded strip.
function shadowCanvas() {
  const W = 512, H = 96, c = makeCanvas(W, H), g = c.getContext('2d')
  g.shadowColor = 'rgba(0,0,0,1)'; g.shadowBlur = 18; g.shadowOffsetY = H * 4
  g.fillStyle = '#000'
  const x = 24, y = 30 - H * 4, w = W - 48, h = H - 60, r = h / 2
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2)
  g.lineTo(x + r, y + h); g.arc(x + r, y + r, r, Math.PI / 2, -Math.PI / 2); g.fill()
  return c
}

// ── Geometry ─────────────────────────────────────────────────────────────
// A rounded strip with two string holes, a little uneven at the edges, lying
// on its face (+y up), `l` along x. UVs from its outline, into `row` of `rows`.
function stripGeometry({ l, w, t, r, holeX, hole }, rand, { row = 0, rows = 1, bow = 0, bevel = 0 } = {}) {
  const s = new THREE.Shape()
  const x0 = -l / 2, x1 = l / 2, y0 = -w / 2, y1 = w / 2
  const wob = () => (rand() - 0.5) * w * 0.035
  const n = 14
  s.moveTo(x0 + r, y0)
  for (let i = 1; i < n; i++) s.lineTo(x0 + r + ((l - 2 * r) * i) / n, y0 + wob())
  s.lineTo(x1 - r, y0)
  s.quadraticCurveTo(x1, y0, x1, y0 + r)
  s.lineTo(x1, y1 - r)
  s.quadraticCurveTo(x1, y1, x1 - r, y1)
  for (let i = n - 1; i > 0; i--) s.lineTo(x0 + r + ((l - 2 * r) * i) / n, y1 + wob())
  s.lineTo(x0 + r, y1)
  s.quadraticCurveTo(x0, y1, x0, y1 - r)
  s.lineTo(x0, y0 + r)
  s.quadraticCurveTo(x0, y0, x0 + r, y0)
  for (const hx of [-holeX, holeX]) {
    const h = new THREE.Path(); h.absarc(hx, 0, hole, 0, Math.PI * 2, true); s.holes.push(h)
  }
  const g = new THREE.ExtrudeGeometry(s, bevel
    ? { depth: t - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 }
    : { depth: t, bevelEnabled: false, curveSegments: 8 })
  if (bevel) g.translate(0, 0, bevel)
  g.rotateX(-Math.PI / 2) // face up; the shape's +y runs up the board (−z)
  const pos = g.attributes.position, uv = g.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const u = (x + l / 2) / l, v = (-z + w / 2) / w
    uv.setXY(i, u, 1 - (row + 1) / rows + v / rows)
    if (bow) pos.setY(i, pos.getY(i) + bow * ((2 * x) / l) ** 2)
  }
  return g
}

// a cord loop round the closed bundle, slightly askew
function wrapGeometry() {
  const hz = COVER.w / 2 + 0.0024, y0 = CLOTH + 0.0006, y1 = coverY + COVER.t + 0.0022
  const pts = [
    [0, y1, -hz * 0.5], [0.004, y1, hz * 0.5], [0.006, y1 - 0.003, hz], [0.008, y0 + 0.003, hz],
    [0.009, y0, hz * 0.5], [0.006, y0, -hz * 0.5], [0.003, y0 + 0.003, -hz], [0.001, y1 - 0.003, -hz],
  ].map(p => new THREE.Vector3(...p))
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 40, 0.0019, 6, true)
}

// the cord's loose end: out of the string hole, over the leaf's end, across
// the board, over the lip at its front edge and down the front
function tailGeometry() {
  const P = PIVOT, y = leafY(0) + LEAF.t
  const t = STAND.tilt
  const x = P.x - 0.16
  const lipTop = new THREE.Vector3(x + 0.002, B.t + LIP.h + 0.0022, B.d / 2 - LIP.d / 2)
  const edge = new THREE.Vector3(x, B.t + LIP.h - 0.003, B.d / 2 + 0.0035)
  const down = new THREE.Vector3(0, -Math.cos(t), Math.sin(t)) // straight down, in the board's frame
  const pts = [
    [P.x, y + 0.0016, P.z], [P.x - 0.03, y + 0.002, P.z + 0.003], [P.x - 0.075, y + 0.0018, P.z + 0.008],
    [P.x - 0.1, y - 0.006, P.z + 0.018], [P.x - 0.12, CLOTH + 0.002, P.z + 0.05], [P.x - 0.15, CLOTH + 0.002, P.z + 0.095],
    [x + 0.006, CLOTH + 0.003, B.d / 2 - LIP.d - 0.004],
  ].map(p => new THREE.Vector3(...p))
  pts.push(lipTop, edge)
  for (const s of [0.03, 0.06, 0.09]) pts.push(edge.clone().addScaledVector(down, s).add(new THREE.Vector3(Math.sin(s * 40) * 0.004, 0, 0.004 + s * 0.02)))
  const curve = new THREE.CatmullRomCurve3(pts)
  return { geo: new THREE.TubeGeometry(curve, 110, 0.002, 6, false), end: pts[pts.length - 1], dir: down }
}

// ── The lectern ──────────────────────────────────────────────────────────
// A scholar's reading stand of plain teak, as old libraries and schools of
// the Tamil country kept them: two shaped end frames on foot rails, a
// stretcher and a shelf between them, and the sloping board on top with a
// lip along its front edge. Stand frame: y up from the floor, +z towards the
// visitor; the board's underside runs at the stand's tilt.
const LIP = { h: 0.013, d: 0.02 }
const SIDE_X = 0.33, SIDE_T = 0.04
const SHELF_Y = 0.44
function lecternGeometry() {
  const tanT = Math.tan(STAND.tilt)
  // the end frame's outline in (−z, y): it waists in a little between its
  // foot and the board, and its top follows the board's slope
  const yTop = s => STAND.top + s * tanT - 0.008
  const shape = new THREE.Shape()
  shape.moveTo(-0.15, 0.06)
  shape.lineTo(0.15, 0.06)
  shape.quadraticCurveTo(0.1, 0.62, 0.19, yTop(0.19))
  shape.lineTo(-0.19, yTop(-0.19))
  shape.quadraticCurveTo(-0.1, 0.62, -0.15, 0.06)
  const side = sx => {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: SIDE_T - 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 18,
    })
    // shape x → −z, extrusion → +x
    g.translate(0, 0, 0.004).rotateY(Math.PI / 2).translate(sx * SIDE_X - SIDE_T / 2, 0, 0)
    return g.index ? g.toNonIndexed() : g
  }
  const parts = [side(-1), side(1)]
  parts.forEach((g, i) => {
    boxUV(g)
    const uv = g.attributes.uv, du = 3.1 + i * 2.7, dv = 1.3 + i * 4.1
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) + du, uv.getY(k) + dv)
  })
  parts.push(
    woodPiece(0.075, 0.06, 0.5, -SIDE_X, 0.03, 0, { across: true, radius: 0.012, seed: 21 }),
    woodPiece(0.075, 0.06, 0.5, SIDE_X, 0.03, 0, { across: true, radius: 0.012, seed: 22 }),
    woodPiece(2 * SIDE_X - SIDE_T, 0.05, 0.04, 0, 0.19, 0.02, { across: true, radius: 0.006, seed: 23 }),
    woodPiece(2 * SIDE_X - SIDE_T, 0.02, 0.27, 0, SHELF_Y, -0.01, { across: true, radius: 0.004, seed: 24 }),
  )
  // all as plain triangle lists with the same attributes, then one geometry
  const keep = ['position', 'normal', 'uv']
  parts.forEach(g => Object.keys(g.attributes).forEach(k => { if (!keep.includes(k)) g.deleteAttribute(k) }))
  return mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)))
}

// the iron stylus (எழுத்தாணி) that cut the letters: a pointed shank, a
// collar and a small ring at its head. Along +y; laid on the board below.
const stylusGeo = new THREE.LatheGeometry([
  [0, 0], [0.0012, 0.008], [0.0022, 0.022], [0.0026, 0.04], [0.0026, 0.15], [0.0038, 0.153], [0.0038, 0.158],
  [0.003, 0.161], [0.0026, 0.172], [0.0042, 0.176], [0.0042, 0.181], [0.0024, 0.186], [0, 0.188],
].map(([x, y]) => new THREE.Vector2(x, y)), 10)

// ── The piece ────────────────────────────────────────────────────────────
const ease = x => x * x * (3 - 2 * x)

export default function PalmLeafStand({ rail, lite }) {
  // the lectern and its board in the doors' teak
  const teak = useTeak([1, 1], { color: '#b09682', envMapIntensity: 0.4 })
  const parts = useMemo(() => {
    const W = lite ? 1024 : 2048
    const { canvas } = leafAtlas(W)
    const leafTex = canvasTexture(canvas)
    leafTex.anisotropy = aniso(8)
    const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, roughness: 0.66, envMapIntensity: 0.3 })
    const leafGeos = Array.from({ length: N }, (_, i) => stripGeometry(LEAF, seeded(300 + i), { row: i, rows: N, bow: 0.0016 }))

    // the covers: old, dark wood, oiled by hands; matt rather than polished
    const coverTex = canvasTexture(woodCanvas(lite ? 512 : 1024, lite ? 64 : 128, 11, { base: '#4f2c16', dark: '40, 20, 6', light: '190, 140, 95', border: true }))
    const coverMat = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.58, envMapIntensity: 0.32 })
    const coverGeo = stripGeometry({ ...COVER, r: 0.014, holeX: LEAF.holeX, hole: LEAF.hole + 0.0006 }, seeded(41), { bevel: 0.0018 })

    const pegTex = canvasTexture(woodCanvas(256, 256, 23, { base: '#38200f', dark: '20, 9, 2', light: '150, 104, 66' }))
    const pegMat = new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.56, envMapIntensity: 0.32 })
    const iron = new THREE.MeshStandardMaterial({ color: '#4a4540', metalness: 0.75, roughness: 0.42, envMapIntensity: 0.6 })

    const lecternGeo = lecternGeometry()
    // the board, its grain along its length, with its lip at the front edge
    const boardGeo = mergeGeometries([
      woodPiece(B.w, B.t, B.d, 0, B.t / 2, 0, { across: true, radius: 0.006, seed: 5 }),
      woodPiece(B.w, LIP.h, LIP.d, 0, B.t + LIP.h / 2 - 0.001, B.d / 2 - LIP.d / 2, { across: true, radius: 0.004, seed: 6 }),
    ])
    // the second manuscript, tied shut, on the shelf: two covers and the
    // edges of its leaves between them
    const stackMat = new THREE.MeshStandardMaterial({ color: '#c4a46e', roughness: 0.8, envMapIntensity: 0.25 })
    const stackGeo = new THREE.BoxGeometry(0.49, 0.022, 0.054)
    const tieGeo = new THREE.TorusGeometry(0.031, 0.0017, 6, 24).rotateY(Math.PI / 2).scale(1, 0.72, 1.12)

    // soft shadows where things stand
    const shadowOf = (round, opacity) => new THREE.MeshBasicMaterial({
      map: canvasTexture(softShadowCanvas(round), false), color: '#000', transparent: true, opacity, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })
    const footShadow = shadowOf(0.25, 0.55)
    const planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)

    const cordMat = new THREE.MeshStandardMaterial({ color: '#6a2618', roughness: 0.88, envMapIntensity: 0.2 })
    const wrapGeo = wrapGeometry()
    const tail = tailGeometry()

    const shadowMat = new THREE.MeshBasicMaterial({ map: canvasTexture(shadowCanvas(), false), color: '#000', transparent: true, opacity: 0.5, depthWrite: false })
    const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    return {
      leafMat, leafGeos, coverMat, coverGeo, pegMat, iron, cordMat, wrapGeo, tail, shadowMat, shadowGeo,
      lecternGeo, boardGeo, stackMat, stackGeo, tieGeo, footShadow, planeGeo,
    }
  }, [lite])
  useEffect(() => () => {
    Object.values(parts).forEach(p => {
      if (Array.isArray(p)) p.forEach(x => x.dispose?.())
      else if (p?.isMaterial) { p.map?.dispose(); p.dispose() } else p?.dispose?.()
    })
    parts.tail.geo.dispose()
  }, [parts])

  const leaves = useRef([]), coverPivot = useRef(), wraps = useRef([]), shadows = useRef()
  const last = useRef('')
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const v = useMemo(() => new THREE.Vector3(), [])
  const sc = useMemo(() => new THREE.Vector3(), [])
  const yAxis = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const WRAP_X = [-0.13, -0.05]

  useFrame(() => {
    const r = rail.smooth
    const cord = span(r, ...STAND_OPEN.cord)
    const cover = ease(span(r, ...STAND_OPEN.cover))
    const fan = ease(span(r, ...STAND_OPEN.fan))
    const key = `${cord.toFixed(4)}|${cover.toFixed(4)}|${fan.toFixed(4)}`
    if (key === last.current) return
    last.current = key
    // the cord's turns slip off the left end, one after the other
    wraps.current.forEach((w, i) => {
      if (!w) return
      const u = Math.min(1, Math.max(0, (cord - i * 0.3) / 0.7))
      w.position.x = BUNDLE.x + WRAP_X[i] - ease(u) * (WRAP_X[i] + 0.34)
      w.scale.setScalar(1 + u * 0.25)
      w.visible = u < 0.98
    })
    // the cover is lifted off and laid on the board in front of the leaves
    const coverAngle = -0.035 * cover
    const cp = coverPivot.current
    if (cp) {
      cp.position.set(
        PIVOT.x + COVER_REST.x * cover,
        coverY + (CLOTH - coverY) * cover + Math.sin(Math.PI * cover) * 0.035,
        PIVOT.z + COVER_REST.z * ease(Math.min(1, cover * 1.25)),
      )
      cp.rotation.y = coverAngle
      cp.rotation.z = Math.sin(Math.PI * cover) * 0.05 // tipped a little as it is lifted
    }
    // the leaves fan out from under the first, each a little behind the one before
    leaves.current.forEach((l, i) => { if (l) l.rotation.y = fan * i * STEP })
    // and their shadows on the board follow them
    const sh = shadows.current
    if (sh) {
      for (let i = 0; i <= N; i++) {
        const a = i < N ? fan * i * STEP : coverAngle
        q.setFromAxisAngle(yAxis, a)
        v.set(LEAF.holeX, 0, 0).applyQuaternion(q).add(i < N ? PIVOT : cp.position).setY(CLOTH + 0.0006 + i * 0.00002)
        sc.set(LEAF.l * 1.08, 1, LEAF.w * 1.9)
        sh.setMatrixAt(i, m4.compose(v, q, sc))
      }
      sh.instanceMatrix.needsUpdate = true
    }
  })

  const P = PIVOT
  const tilt = STAND.tilt
  const shelfTop = SHELF_Y + 0.01
  return (
    <group position={STAND.pos} rotation-y={STAND.yaw}>
      {/* the lectern on the floor, and its shadow */}
      <mesh material={parts.footShadow} geometry={parts.planeGeo} position-y={0.003} scale={[1.25, 1, 0.9]} />
      <mesh material={teak} geometry={parts.lecternGeo} />
      {/* the bundle put away on the shelf, tied */}
      <group position={[0, shelfTop, -0.01]}>
        <mesh material={parts.coverMat} geometry={parts.coverGeo} scale={[0.82, 1, 1]} />
        <mesh material={parts.stackMat} geometry={parts.stackGeo} position-y={COVER.t + 0.011} />
        <mesh material={parts.coverMat} geometry={parts.coverGeo} scale={[0.82, 1, 1]} position-y={COVER.t + 0.022} />
        {[-0.12, 0.13].map(x => <mesh key={x} material={parts.cordMat} geometry={parts.tieGeo} position={[x, COVER.t + 0.011, 0]} />)}
      </group>
      {/* the warm light the floor and the hall throw back on its front */}
      <pointLight position={[0.35, 1.5, 1.5]} color="#ffd6a8" intensity={2.2} distance={3.6} decay={1.6} />

      {/* the board, leaning towards the visitor, and everything on it */}
      <group position-y={STAND.top} rotation-x={tilt}>
        <mesh material={teak} geometry={parts.boardGeo} />

        <instancedMesh ref={shadows} args={[parts.shadowGeo, parts.shadowMat, N + 1]} frustumCulled={false} />

        {/* the bottom cover stays; the leaves fan about the cord's hole */}
        <mesh material={parts.coverMat} geometry={parts.coverGeo} position={[BUNDLE.x, CLOTH, BUNDLE.z]} />
        {parts.leafGeos.map((geo, i) => (
          <group key={i} ref={el => { leaves.current[i] = el }} position={[P.x, leafY(i), P.z]}>
            <mesh material={parts.leafMat} geometry={geo} position-x={LEAF.holeX} />
          </group>
        ))}
        <group ref={coverPivot} position={[P.x, coverY, P.z]}>
          <mesh material={parts.coverMat} geometry={parts.coverGeo} position-x={LEAF.holeX} />
        </group>

        {/* the stylus, put down in the right margin, its point against the lip */}
        <mesh material={parts.iron} geometry={stylusGeo} rotation={[-Math.PI / 2, 0, 0.0]}
          position={[0.385, B.t + 0.0028, B.d / 2 - LIP.d - 0.0015]} />

        {/* the cord: turns round the bundle, and its loose end with a wooden peg */}
        {WRAP_X.map((x, i) => (
          <mesh key={i} ref={el => { wraps.current[i] = el }} material={parts.cordMat} geometry={parts.wrapGeo} position={[BUNDLE.x + x, 0, BUNDLE.z]} />
        ))}
        <mesh material={parts.cordMat} geometry={parts.tail.geo} />
        <mesh material={parts.pegMat} position={parts.tail.end.clone().addScaledVector(parts.tail.dir, 0.014)} rotation-x={-tilt}>
          <cylinderGeometry args={[0.005, 0.0065, 0.03, 10]} />
        </mesh>
      </group>
    </group>
  )
}
