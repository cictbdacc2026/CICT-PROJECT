import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { makeCanvas, canvasTexture } from './canvasArt'
import { STAND, STAND_OPEN, span } from './path'
import { useTeak, brass } from './materials'
import { woodPiece } from './Door'
import { boxUV } from './models'
import { aniso } from './device'

// A palm-leaf manuscript (ஓலைச்சுவடி) on a scholar's reading stand in the
// hall, as old libraries of the Tamil country kept them: a plain teak
// lectern, a madder-red cotton cloth spread on its sloping board (bundles
// were kept wrapped in red cloth) and spilling over its edge, the bundle on
// the cloth between two wooden covers with a cord through one string hole
// wound round it, and the iron stylus that cut the letters laid by the leaves.
// On the shelf below, a second bundle tied shut and the small brass bowl of
// lampblack, with its cotton dauber, that is rubbed into the cut letters to
// blacken them. The leaves carry two chapters of the Tirukkural, on learning
// and on knowledge (கல்வி, அறிவுடைமை).
// As the visitor comes up to it (STAND_OPEN) the cord slips off, the top cover
// is lifted away and laid in front, and the leaves fan out from under the
// first. Each leaf is cut from a painted atlas: its honey-coloured face with
// its fibres and veins, its oxidised edges, chipped ends and string holes,
// and five lines of small incised letters filled with lampblack, which the
// light picks out from the side (a height map of the same cuts and fibres).
// Each leaf curls a little, as dried palm leaf does.

// ── Sizes (metres) ───────────────────────────────────────────────────────
const LEAF = { l: 0.6, w: 0.05, t: 0.0003, gap: 0.0014, hole: 0.0034, holeX: 0.205 }
const COVER = { l: 0.62, w: 0.058, t: 0.0095 }
const N = 10 // leaves
const STEP = 0.062 // fan angle between leaves (radians)
const { board: B } = STAND
const CLOTH = B.t + 0.0032 // the cloth's top: where the bottom cover lies
const BUNDLE = { x: 0.01, z: 0.115 } // the closed bundle's middle on the board
const PIVOT = new THREE.Vector3(BUNDLE.x - LEAF.holeX, 0, BUNDLE.z) // the cord's hole: the fan turns about it
const leafY = i => CLOTH + COVER.t + 0.0004 + (N - 1 - i) * LEAF.gap // leaf 0 on top
const coverY = CLOTH + COVER.t + N * LEAF.gap + 0.0004
// where the top cover is laid once it is taken off: on the cloth, in front
// of the leaves and clear of the cord and the stylus (offsets from the pivot)
const COVER_REST = { x: 0.035, z: 0.078 }

// The text: chapter 40 of the Tirukkural, on learning, and chapter 43, on
// knowledge, as a scribe would copy them, each couplet closed by its number
// in Tamil numerals. The first leaf carries 391 alone, as a title.
const TEXT = [
  [391, 'கற்க கசடறக் கற்பவை கற்றபின் / நிற்க அதற்குத் தக'],
  [392, 'எண்ணென்ப ஏனை எழுத்தென்ப இவ்விரண்டும் / கண்ணென்ப வாழும் உயிர்க்கு'],
  [393, 'கண்ணுடையர் என்பவர் கற்றோர் முகத்திரண்டு / புண்ணுடையர் கல்லா தவர்'],
  [394, 'உவப்பத் தலைக்கூடி உள்ளப் பிரிதல் / அனைத்தே புலவர் தொழில்'],
  [395, 'உடையார்முன் இல்லார்போல் ஏக்கற்றுங் கற்றார் / கடையரே கல்லா தவர்'],
  [396, 'தொட்டனைத் தூறும் மணற்கேணி மாந்தர்க்குக் / கற்றனைத் தூறும் அறிவு'],
  [397, 'யாதானும் நாடாமால் ஊராமால் என்னொருவன் / சாந்துணையுங் கல்லாத வாறு'],
  [399, 'தாமின் புறுவது உலகின் புறக்கண்டு / காமுறுவர் கற்றறிந் தார்'],
  [400, 'கேடில் விழுச்செல்வம் கல்வி யொருவற்கு / மாடல்ல மற்றை யவை'],
  [0, 'அறிவுடைமை'],
  [421, 'அறிவற்றங் காக்குங் கருவி செறுவார்க்கும் / உள்ளழிக்க லாகா அரண்'],
  [422, 'சென்ற இடத்தால் செலவிடா தீதொரீஇ / நன்றின்பால் உய்ப்ப தறிவு'],
  [423, 'எப்பொருள் யார்யார்வாய்க் கேட்பினும் அப்பொருள் / மெய்ப்பொருள் காண்ப தறிவு'],
  [424, 'எண்பொருள வாகச் செலச்சொல்லித் தான்பிறர்வாய் / நுண்பொருள் காண்ப தறிவு'],
  [425, 'உலகம் தழீஇய தொட்பம் மலர்தலும் / கூம்பலும் இல்ல தறிவு'],
  [426, 'எவ்வ துறைவது உலகம் உலகத்தோடு / அவ்வ துறைவ தறிவு'],
  [427, 'அறிவுடையார் ஆவ தறிவார் அறிவிலார் / அஃதறி கல்லா தவர்'],
  [428, 'அஞ்சுவ தஞ்சாமை பேதைமை அஞ்சுவது / அஞ்சல் அறிவார் தொழில்'],
  [429, 'எதிரதாக் காக்கும் அறிவினார்க் கில்லை / அதிர வருவதோர் நோய்'],
  [430, 'அறிவுடையார் எல்லா முடையார் அறிவிலார் / என்னுடைய ரேனும் இலர்'],
]
const DIGITS = ['', '௧', '௨', '௩', '௪', '௫', '௬', '௭', '௮', '௯']
// the old Tamil numerals, with signs for ten (௰) and a hundred (௱): 392 is ௩௱௯௰௨
const tamilNumber = n => {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10
  return (h ? `${h > 1 ? DIGITS[h] : ''}௱` : '') + (t ? `${t > 1 ? DIGITS[t] : ''}௰` : '') + DIGITS[u]
}

// a small seeded random, so the leaves look the same on every visit
function seeded(seed) {
  let s = seed >>> 0 || 1
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
}
const INK_FONT = '"Noto Sans Tamil", "Noto Serif Tamil", "Nirmala UI", sans-serif'
const HOLES_U = [0.5 - LEAF.holeX / LEAF.l, 0.5 + LEAF.holeX / LEAF.l]

// ── One leaf's outline in its row of the atlas ───────────────────────────
// The long edges a little uneven, the ends cut square with rounded corners
// and a slight swell, and on some leaves a chip out of a corner.
function leafOutline(W, H, rand) {
  const n = 36
  const edge = () => 1.4 + rand() * H * 0.018
  return {
    W, H, n, r: H * 0.3,
    top: Array.from({ length: n + 1 }, edge),
    bot: Array.from({ length: n + 1 }, edge),
    chip: [rand() < 0.22, rand() < 0.22, rand() < 0.18, rand() < 0.18], // top-right, bottom-right, bottom-left, top-left
    swell: [H * (0.02 + rand() * 0.03), H * (0.02 + rand() * 0.03)],
  }
}
function traceOutline(g, o) {
  const { W, H, n, r, top, bot, chip, swell } = o
  const x = i => r + ((W - 2 * r) * i) / n
  g.beginPath()
  g.moveTo(x(0), top[0])
  for (let i = 1; i <= n; i++) g.lineTo(x(i), top[i])
  if (chip[0]) { g.lineTo(W - r * 0.45, H * 0.16); g.lineTo(W - r * 0.2, H * 0.12); g.lineTo(W - 1.5, r * 1.1) } else g.quadraticCurveTo(W - 1.5, 1.5, W - 1.5, r)
  g.quadraticCurveTo(W - 1.5 + swell[1], H / 2, W - 1.5, H - r)
  if (chip[1]) { g.lineTo(W - r * 0.25, H * 0.86); g.lineTo(W - r * 0.5, H * 0.83); g.lineTo(x(n), H - bot[n]) } else g.quadraticCurveTo(W - 1.5, H - 1.5, x(n), H - bot[n])
  for (let i = n - 1; i >= 0; i--) g.lineTo(x(i), H - bot[i])
  if (chip[2]) { g.lineTo(r * 0.5, H * 0.84); g.lineTo(r * 0.22, H * 0.88); g.lineTo(1.5, H - r * 1.1) } else g.quadraticCurveTo(1.5, H - 1.5, 1.5, H - r)
  g.quadraticCurveTo(1.5 - swell[0], H / 2, 1.5, r)
  if (chip[3]) { g.lineTo(r * 0.3, H * 0.13); g.lineTo(r * 0.55, H * 0.17); g.lineTo(x(0), top[0]) } else g.quadraticCurveTo(1.5, 1.5, x(0), top[0])
  g.closePath()
}

// The face: honey to pale straw, deeper towards the edges; the tone wanders
// along the leaf; fine fibres and a few longer veins run its length (on the
// height map too, as a faint ribbing); the edges and ends darkened by age and
// hands; a few spots of foxing and a faint water mark.
function paintLeaf(g, b, W, H, rand, o) {
  const pale = [226, 202, 146], honey = [205, 160, 96]
  const k = rand()
  const mid = pale.map((c, i) => Math.round(c + (honey[i] - c) * k))
  const rgb = (c, f = 1) => `rgb(${c.map(v => Math.round(v * f)).join(',')})`
  const base = g.createLinearGradient(0, 0, 0, H)
  base.addColorStop(0, rgb(mid, 0.74)); base.addColorStop(0.12, rgb(mid, 0.9)); base.addColorStop(0.5, rgb(mid, 1.02))
  base.addColorStop(0.88, rgb(mid, 0.9)); base.addColorStop(1, rgb(mid, 0.72))
  g.fillStyle = base; g.fillRect(0, 0, W, H)
  b.fillStyle = '#808080'; b.fillRect(0, 0, W, H)
  for (let i = 0; i < 10; i++) {
    const x = rand() * W, y = rand() * H, r = H * (1.4 + rand() * 3.6)
    const dark = rand() < 0.6
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, dark ? `rgba(120, 78, 30, ${0.05 + rand() * 0.1})` : `rgba(255, 240, 200, ${0.05 + rand() * 0.08})`)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad; g.fillRect(0, 0, W, H)
  }
  const s = H / 170 // line widths were tuned on a row 170 px high
  // fibres: short, many, the leaf's grain
  for (let i = 0; i < 220; i++) {
    const y = rand() * H, a = 0.03 + rand() * 0.1, dark = rand() < 0.6
    const x0 = rand() * W * 0.5, x1 = x0 + W * (0.2 + rand() * 0.8)
    const lw = (0.4 + rand() * 1.1) * s, dy = (rand() - 0.5) * 2.5
    for (const [ctx, col] of [[g, dark ? `rgba(98, 62, 24, ${a})` : `rgba(255, 246, 220, ${a})`], [b, dark ? `rgba(80,80,80,${a * 1.6})` : `rgba(176,176,176,${a * 1.6})`]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.bezierCurveTo(x0 + (x1 - x0) / 3, y + dy, x0 + (2 * (x1 - x0)) / 3, y - dy, x1, y + dy * 0.5); ctx.stroke()
    }
  }
  // veins: long, faint, nearly parallel
  for (let i = 0; i < 9; i++) {
    const y = H * (0.08 + 0.84 * (i + rand() * 0.6) / 9)
    for (const [ctx, col, lw] of [[g, 'rgba(110, 72, 30, 0.1)', 1.6 * s], [g, 'rgba(255, 244, 214, 0.08)', 1 * s], [b, 'rgba(60,60,60,0.2)', 2.2 * s]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw
      ctx.beginPath()
      for (let x = 0; x <= W; x += W / 24) ctx.lineTo(x, y + Math.sin(x * 0.004 + i) * 1.2 * s + (ctx === g && lw < 1.5 * s ? 1.4 * s : 0))
      ctx.stroke()
    }
  }
  // browner ends, from handling
  for (const [x0, x1] of [[0, W * 0.09], [W, W * 0.91]]) {
    const grad = g.createLinearGradient(x0, 0, x1, 0)
    grad.addColorStop(0, 'rgba(84, 50, 16, 0.55)'); grad.addColorStop(1, 'rgba(84, 50, 16, 0)')
    g.fillStyle = grad; g.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), H)
  }
  // foxing and a water mark
  for (let i = 0; i < 18; i++) {
    const x = rand() * W, y = rand() * H, r = (0.6 + rand() * 2.4) * s
    g.fillStyle = `rgba(70, 40, 14, ${0.12 + rand() * 0.3})`
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill()
  }
  if (rand() < 0.6) {
    const x = rand() * W, y = rand() * H, r = H * (0.3 + rand() * 0.4)
    g.strokeStyle = `rgba(110, 70, 28, ${0.08 + rand() * 0.06})`; g.lineWidth = 1.4 * s
    g.beginPath(); g.ellipse(x, y, r * 1.8, r, 0, 0, Math.PI * 2); g.stroke()
  }
  // the edges, darkened by air and hands: a wide soft band, then a thin dark rim
  traceOutline(g, o)
  g.strokeStyle = 'rgba(96, 58, 22, 0.32)'; g.lineWidth = H * 0.1; g.stroke()
  g.strokeStyle = 'rgba(66, 38, 12, 0.6)'; g.lineWidth = H * 0.028; g.stroke()
  // worn, darker rims round the string holes
  for (const u of HOLES_U) {
    const grad = g.createRadialGradient(u * W, H / 2, 0, u * W, H / 2, H * 0.2)
    grad.addColorStop(0, 'rgba(58, 32, 10, 0.75)'); grad.addColorStop(1, 'rgba(58, 32, 10, 0)')
    g.fillStyle = grad; g.fillRect(u * W - H * 0.22, H * 0.28, H * 0.44, H * 0.44)
  }
}

// One word, cut and inked: on the face a soft grey of lampblack rubbed round
// the cut, then the letters dark in it (a few worn paler); on the height map
// the cut as a groove with a slight lip below it.
function inkWord(g, b, w, x, y, size, rand, alpha = 1) {
  const rot = (rand() - 0.5) * 0.02
  const worn = rand() < 0.1 ? 0.6 : 1
  g.save(); g.translate(x, y); g.rotate(rot)
  g.shadowColor = `rgba(40, 24, 10, ${0.35 * alpha * worn})`; g.shadowBlur = size * 0.3
  g.fillStyle = `rgba(40, 24, 10, ${0.22 * alpha * worn})`; g.fillText(w, 0, 0)
  g.shadowBlur = 0; g.shadowColor = 'transparent'
  g.fillStyle = `rgba(255, 238, 200, ${0.22 * alpha})`; g.fillText(w, size * 0.02, size * 0.05)
  g.fillStyle = `rgba(26, 15, 6, ${(0.82 + rand() * 0.14) * alpha * worn})`; g.fillText(w, 0, 0)
  g.restore()
  b.save(); b.translate(x, y); b.rotate(rot)
  b.fillStyle = 'rgba(190,190,190,0.7)'; b.fillText(w, 0, size * 0.06)
  b.fillStyle = 'rgba(30,30,30,0.95)'; b.fillText(w, 0, 0)
  b.restore()
}

// Words flowed along a leaf's lines, round its two string holes; '/' ends a
// line. Returns how many of `words` it placed.
function inscribe(g, b, W, H, rand, words, lines, size) {
  const holes = HOLES_U.map(u => u * W)
  const clear = H * 0.26
  const segs = [[W * 0.045, holes[0] - clear], [holes[0] + clear, holes[1] - clear], [holes[1] + clear, W * 0.962]]
  const ys = Array.from({ length: lines }, (_, i) => H * (0.5 + (i - (lines - 1) / 2) * (0.7 / lines)))
  for (const ctx of [g, b]) { ctx.font = `500 ${size}px ${INK_FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left' }
  const space = size * 0.3
  let li = 0, si = 0, x = segs[0][0], n = 0
  const next = () => { si++; if (si >= segs.length) { si = 0; li++ } x = segs[si][0] }
  for (const w of words) {
    if (li >= lines) break
    if (w === '/') { n++; continue }
    const ww = g.measureText(w).width
    let guard = 0
    while (li < lines && x + ww > segs[si][1] && guard++ < 6) next()
    if (li >= lines) break
    inkWord(g, b, w, x, ys[li] + (rand() - 0.5) * size * 0.08, size, rand)
    x += ww + space
    n++
  }
  return n
}

// a small eight-petalled flower, as scribes set at a title
function rosette(g, b, cx, cy, r) {
  for (const [ctx, col, lw] of [[g, 'rgba(30, 18, 8, 0.85)', r * 0.12], [b, 'rgba(30,30,30,0.9)', r * 0.14]]) {
    ctx.strokeStyle = col; ctx.lineWidth = lw
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      ctx.beginPath(); ctx.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.45, r * 0.18, a, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2); ctx.stroke()
  }
}

// The first leaf: verse 391 alone, as a title, its two lines set between the
// string holes, as large as they fit, with a flower in each outer panel.
function inscribeTitle(g, b, W, H, rand, lines, size) {
  const holes = HOLES_U.map(u => u * W)
  const clear = H * 0.4
  const x0 = holes[0] + clear, x1 = holes[1] - clear
  let s = size
  for (let k = 0; k < 14; k++) {
    g.font = `500 ${s}px ${INK_FONT}`
    if (Math.max(...lines.map(l => g.measureText(l).width)) <= (x1 - x0) * 0.95) break
    s *= 0.94
  }
  for (const ctx of [g, b]) { ctx.font = `500 ${s}px ${INK_FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left' }
  lines.forEach((l, i) => {
    const w = g.measureText(l).width
    inkWord(g, b, l, (x0 + x1) / 2 - w / 2, H * (0.33 + i * 0.36), s, rand)
  })
  rosette(g, b, (W * 0.05 + holes[0] - H * 0.3) / 2, H / 2, H * 0.22)
  rosette(g, b, (holes[1] + H * 0.3 + W * 0.95) / 2, H / 2, H * 0.22)
}

// The atlas: one row per leaf, its face (with transparency round the leaf
// and in its holes) and its height map.
function leafAtlas(W) {
  const rowH = Math.round(W * LEAF.w / LEAF.l)
  const c = makeCanvas(W, rowH * N), g = c.getContext('2d')
  const bc = makeCanvas(W, rowH * N), b = bc.getContext('2d')
  // the running text for leaves 2…N: the couplets after the first, numbered
  const run = TEXT.slice(1).flatMap(([n, k]) => (n ? [...k.split(' '), tamilNumber(n)] : [k]))
  let at = 0
  for (let i = 0; i < N; i++) {
    const rand = seeded(17 + i * 101)
    const o = leafOutline(W, rowH, rand)
    for (const ctx of [g, b]) { ctx.save(); ctx.translate(0, i * rowH); traceOutline(ctx, o); ctx.clip() }
    paintLeaf(g, b, W, rowH, rand, o)
    // the leaf's number in the margin, as scribes kept their place (the
    // title leaf on top is left clean)
    if (i > 0) {
      g.save(); g.translate(W * 0.022, rowH / 2); g.rotate(-Math.PI / 2)
      g.font = `500 ${rowH * 0.15}px ${INK_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillStyle = 'rgba(40, 24, 10, 0.78)'; g.fillText(tamilNumber(i + 1), 0, 0)
      g.restore()
    }
    if (i === 0) {
      const [l1, l2] = TEXT[0][1].split(' / ')
      inscribeTitle(g, b, W, rowH, rand, [l1, `${l2} ${tamilNumber(TEXT[0][0])}`], rowH * 0.22)
    } else {
      at += inscribe(g, b, W, rowH, rand, run.slice(at, at + 60), 5, rowH * 0.105)
      if (at >= run.length) at = 0
    }
    g.restore(); b.restore()
    // the string holes, punched through
    g.save(); g.globalCompositeOperation = 'destination-out'
    for (const u of HOLES_U) { g.beginPath(); g.arc(u * W, i * rowH + rowH / 2, (LEAF.hole / LEAF.l) * W, 0, Math.PI * 2); g.fill() }
    g.restore()
  }
  return { canvas: c, bump: bc }
}

// ── The cloth ────────────────────────────────────────────────────────────
// Handloom cotton dyed with madder: a fine uneven weave, faded in patches and
// along the folds it was kept in, and along each long edge a narrow woven
// border, two thin ochre lines with a dark one between and a row of small
// lozenges. u runs across the board, v up it.
function clothCanvas(W, H) {
  const c = makeCanvas(W, H), g = c.getContext('2d'), rand = seeded(907)
  g.fillStyle = '#7a1c13'; g.fillRect(0, 0, W, H)
  for (let i = 0; i < 34; i++) {
    const x = rand() * W, y = rand() * H, r = H * (0.12 + rand() * 0.45), light = rand() < 0.5
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, light ? `rgba(176, 74, 50, ${0.06 + rand() * 0.12})` : `rgba(52, 8, 5, ${0.08 + rand() * 0.14})`)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad; g.fillRect(0, 0, W, H)
  }
  // the weave: warp and weft, each thread a little different, some slubs
  const px = W / 1024
  for (let y = 0; y < H; y += 2 * px) { g.fillStyle = `rgba(${rand() < 0.5 ? '36,5,3' : '210,110,86'}, ${0.04 + rand() * 0.09})`; g.fillRect(0, y, W, px) }
  for (let x = 0; x < W; x += 2 * px) { g.fillStyle = `rgba(${rand() < 0.5 ? '36,5,3' : '210,110,86'}, ${0.03 + rand() * 0.07})`; g.fillRect(x, 0, px, H) }
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(${rand() < 0.5 ? '40,6,4' : '200,104,80'}, ${0.12 + rand() * 0.16})`
    g.fillRect(rand() * W, rand() * H, (6 + rand() * 30) * px, px * 1.2)
  }
  // the borders: narrow, a little in from each long edge
  for (const top of [true, false]) {
    const h = H * 0.06, y0 = top ? H * 0.035 : H - H * 0.035 - h
    const stripe = (f, t, col) => { g.fillStyle = col; g.fillRect(0, y0 + h * f, W, h * t) }
    stripe(0, 1, 'rgba(58, 10, 6, 0.55)')
    stripe(0.06, 0.11, '#a87a34'); stripe(0.83, 0.11, '#a87a34'); stripe(0.27, 0.05, '#2a0b07'); stripe(0.68, 0.05, '#2a0b07')
    g.fillStyle = 'rgba(190, 146, 70, 0.85)'
    const cy = y0 + h * 0.475, d = h * 0.14
    for (let x = d; x < W; x += d * 4.4) { g.beginPath(); g.moveTo(x, cy - d); g.lineTo(x + d, cy); g.lineTo(x, cy + d); g.lineTo(x - d, cy); g.closePath(); g.fill() }
    for (let x = 0; x < W; x += 2 * px) { g.fillStyle = `rgba(0,0,0,${rand() * 0.14})`; g.fillRect(x, y0, px, h) }
  }
  // faded along the folds
  for (const [x, y, w, h] of [[W * 0.5 - 8 * px, 0, 16 * px, H], [0, H * 0.52 - 8 * px, W, 16 * px]]) {
    g.fillStyle = 'rgba(200, 110, 86, 0.1)'; g.fillRect(x, y, w, h)
  }
  return c
}

// Laid on the board, folded once each way (the creases still show), with
// small wrinkles, flatter under the bundle, and spilling over the board's
// left edge. In the board's frame; the hanging part follows the board's normal
// (near enough to straight down at this slope).
const CLOTH_X = [-0.54, 0.415], CLOTH_Z = [-0.215, 0.232]
function clothGeometry() {
  const [x0, x1] = CLOTH_X, [z0, z1] = CLOTH_Z
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 110, 44).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2)
  const pos = g.attributes.position
  const edge = -B.w / 2, R = 0.012, MAX = 1.32, top = B.t + 0.0011
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    // flatter under the bundle and where its cover is laid down
    const under = x > -0.37 && x < 0.39 && z > 0.06 && z < 0.235 ? 0.3 : 1
    const wr = (0.00055 * Math.sin(x * 37 + z * 11) + 0.00045 * Math.sin(z * 53 - x * 7) + 0.0003 * Math.sin(x * 91 + z * 67)) * under
    const crease = 0.0008 * Math.exp(-(((x + 0.065) / 0.006) ** 2)) + 0.0006 * Math.exp(-(((z - 0.01) / 0.006) ** 2))
    // and a soft ruck where it was pushed aside, at the back right, clear of the leaves
    const ruck = 0.0028 * Math.exp(-(((x - 0.33) / 0.05) ** 2) - (((z + 0.17) / 0.035) ** 2)) * (0.6 + 0.4 * Math.sin(x * 90))
    if (x >= edge) { pos.setY(i, top + 0.0011 + wr + crease * under + ruck); continue }
    // over the edge: round a small curve, then hanging, swinging a little
    const s = edge - x
    const th = Math.min(s / R, MAX)
    let px = edge - R * Math.sin(th), py = top - R + R * Math.cos(th)
    if (s > R * MAX) {
      const rest = s - R * MAX
      px -= rest * Math.cos(MAX); py -= rest * Math.sin(MAX)
      px += Math.sin(z * 31) * 0.004 * rest / 0.1 // soft folds in the hanging part
    }
    pos.setXYZ(i, px, py, z)
  }
  g.computeVertexNormals()
  return g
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
    // an incised double border and a small rosette, as on old covers, and the
    // covers' edges rubbed paler by handling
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
    g.strokeStyle = `rgba(${light}, 0.22)`; g.lineWidth = H * 0.08; g.strokeRect(0, 0, W, H)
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
// A leaf: a thin sheet lying on its face (+y up), `l` along x, cut out by its
// row of the atlas (outline and holes by transparency). It curls as dried
// palm leaf does: its ends lift a little, its long edges cup, a slow wave runs
// along it and it twists a touch; each leaf its own, all close enough to lie
// on one another.
function leafGeometry(rand, row) {
  const g = new THREE.PlaneGeometry(LEAF.l, LEAF.w, 80, 6).rotateX(-Math.PI / 2)
  const pos = g.attributes.position, uv = g.attributes.uv
  const bow = 0.0013 * (0.85 + rand() * 0.3), cup = 0.0006 * (0.8 + rand() * 0.4)
  const wave = { a: 0.00028 + rand() * 0.00025, k: 1.3 + rand() * 1.2, p: rand() * 6.28 }
  const twist = (rand() - 0.5) * 0.0007
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const u = x / (LEAF.l / 2), v = z / (LEAF.w / 2)
    pos.setY(i, bow * u * u + cup * v * v + wave.a * Math.sin(u * Math.PI * wave.k + wave.p) + twist * u * v)
    uv.setY(i, 1 - (row + 1) / N + uv.getY(i) / N)
  }
  g.computeVertexNormals()
  return g
}

// A rounded strip with two string holes, a little uneven at the edges, lying
// on its face (+y up), `l` along x: the covers.
function stripGeometry({ l, w, t, r, holeX, hole }, rand, { bevel = 0 } = {}) {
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
    uv.setXY(i, (x + l / 2) / l, (-z + w / 2) / w)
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
// the cloth, over the lip at the board's front edge and down the front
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

// the small brass bowl of lampblack, its rim rolled, and the paste in it
const bowlGeo = new THREE.LatheGeometry([
  [0, 0], [0.019, 0], [0.024, 0.002], [0.029, 0.008], [0.032, 0.015], [0.033, 0.021], [0.0345, 0.0235], [0.0335, 0.025],
  [0.0315, 0.0225], [0.0295, 0.016], [0.026, 0.009], [0.019, 0.0045], [0, 0.0038],
].map(([x, y]) => new THREE.Vector2(x, y)), 36)

// ── The piece ────────────────────────────────────────────────────────────
const ease = x => x * x * (3 - 2 * x)

export default function PalmLeafStand({ rail, lite }) {
  // the lectern and its board in the doors' teak
  const teak = useTeak([1, 1], { color: '#b09682', envMapIntensity: 0.4 })
  const parts = useMemo(() => {
    const W = lite ? 1024 : 2048
    const { canvas, bump } = leafAtlas(W)
    const leafTex = canvasTexture(canvas)
    leafTex.anisotropy = aniso(8)
    const bumpTex = canvasTexture(bump, false)
    bumpTex.anisotropy = aniso(8)
    const leafMat = new THREE.MeshStandardMaterial({
      map: leafTex, bumpMap: bumpTex, bumpScale: lite ? 1.6 : 2.4, roughness: 0.6, envMapIntensity: 0.3,
      alphaTest: 0.5, side: THREE.DoubleSide,
    })
    leafMat.alphaToCoverage = true // smooth cut edges under multisampling
    const leafGeos = Array.from({ length: N }, (_, i) => leafGeometry(seeded(300 + i), i))

    // the covers: old, dark wood, oiled by hands; matt rather than polished
    const coverTex = canvasTexture(woodCanvas(lite ? 512 : 1024, lite ? 64 : 128, 11, { base: '#4f2c16', dark: '40, 20, 6', light: '190, 140, 95', border: true }))
    const coverMat = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.58, envMapIntensity: 0.32 })
    const coverGeo = stripGeometry({ ...COVER, r: 0.014, holeX: LEAF.holeX, hole: LEAF.hole + 0.0006 }, seeded(41), { bevel: 0.0018 })

    const pegTex = canvasTexture(woodCanvas(256, 256, 23, { base: '#38200f', dark: '20, 9, 2', light: '150, 104, 66' }))
    const pegMat = new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.56, envMapIntensity: 0.32 })
    const iron = new THREE.MeshStandardMaterial({ color: '#4a4540', metalness: 0.75, roughness: 0.42, envMapIntensity: 0.6 })

    // the cloth: cotton takes the light softly, with a sheen at grazing angles
    const clothTex = canvasTexture(clothCanvas(lite ? 1024 : 2048, lite ? 512 : 1024))
    clothTex.anisotropy = aniso(8)
    const clothMat = lite
      ? new THREE.MeshStandardMaterial({ map: clothTex, roughness: 0.92, envMapIntensity: 0.25, side: THREE.DoubleSide })
      : new THREE.MeshPhysicalMaterial({
        map: clothTex, roughness: 0.9, envMapIntensity: 0.25, side: THREE.DoubleSide,
        sheen: 0.8, sheenRoughness: 0.55, sheenColor: new THREE.Color('#e08a70'),
      })
    const clothGeo = clothGeometry()

    const lecternGeo = lecternGeometry()
    // the board, its grain along its length, with its lip at the front edge
    const boardGeo = mergeGeometries([
      woodPiece(B.w, B.t, B.d, 0, B.t / 2, 0, { across: true, radius: 0.006, seed: 5 }),
      woodPiece(B.w, LIP.h, LIP.d, 0, B.t + LIP.h / 2 - 0.001, B.d / 2 - LIP.d / 2, { across: true, radius: 0.004, seed: 6 }),
    ])
    // the second manuscript, tied shut, on the shelf: two covers and the
    // edges of its leaves between them
    const stackMat = new THREE.MeshStandardMaterial({ color: '#c39a5e', roughness: 0.8, envMapIntensity: 0.25 })
    const stackGeo = new THREE.BoxGeometry(0.49, 0.022, 0.05)
    const tieGeo = new THREE.TorusGeometry(0.029, 0.0017, 6, 24).rotateY(Math.PI / 2).scale(1, 0.72, 1.12)
    // lampblack: matt black with an oily gleam
    const soot = new THREE.MeshStandardMaterial({ color: '#0d0a08', roughness: 0.42, envMapIntensity: 0.5 })
    const cotton = new THREE.MeshStandardMaterial({ color: '#3a3430', roughness: 0.95, envMapIntensity: 0.2 })

    // soft shadows where things stand
    const shadowOf = (round, opacity) => new THREE.MeshBasicMaterial({
      map: canvasTexture(softShadowCanvas(round), false), color: '#000', transparent: true, opacity, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })
    const footShadow = shadowOf(0.25, 0.55)
    const roundShadow = shadowOf(1, 0.6)
    const planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)

    const cordMat = new THREE.MeshStandardMaterial({ color: '#6a2618', roughness: 0.88, envMapIntensity: 0.2 })
    const wrapGeo = wrapGeometry()
    const tail = tailGeometry()

    const shadowMat = new THREE.MeshBasicMaterial({ map: canvasTexture(shadowCanvas(), false), color: '#000', transparent: true, opacity: 0.5, depthWrite: false })
    const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    return {
      leafMat, leafGeos, coverMat, coverGeo, pegMat, iron, cordMat, wrapGeo, tail, shadowMat, shadowGeo,
      clothMat, clothGeo, lecternGeo, boardGeo, stackMat, stackGeo, tieGeo, soot, cotton,
      footShadow, roundShadow, planeGeo,
    }
  }, [lite])
  useEffect(() => () => {
    Object.values(parts).forEach(p => {
      if (Array.isArray(p)) p.forEach(x => x.dispose?.())
      else if (p?.isMaterial) { p.map?.dispose(); p.bumpMap?.dispose(); p.dispose() } else p?.dispose?.()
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
    // the cover is lifted off and laid on the cloth in front of the leaves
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
    // and their shadows on the cloth follow them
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
      {/* on the shelf: the bundle put away, tied, and the bowl of lampblack */}
      <group position={[-0.05, shelfTop, -0.01]}>
        <mesh material={parts.coverMat} geometry={parts.coverGeo} scale={[0.82, 1, 1]} />
        <mesh material={parts.stackMat} geometry={parts.stackGeo} position-y={COVER.t + 0.011} />
        <mesh material={parts.coverMat} geometry={parts.coverGeo} scale={[0.82, 1, 1]} position-y={COVER.t + 0.022} />
        {[-0.12, 0.13].map(x => <mesh key={x} material={parts.cordMat} geometry={parts.tieGeo} position={[x, COVER.t + 0.011, 0]} />)}
      </group>
      <group position={[0.255, shelfTop, 0.035]}>
        <mesh material={parts.roundShadow} geometry={parts.planeGeo} position-y={0.0015} scale={0.11} />
        <mesh material={brass} geometry={bowlGeo} />
        <mesh material={parts.soot} position-y={0.0165} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.0292, 28]} />
        </mesh>
        {/* the cotton dauber, black with use, resting on the rim */}
        <mesh material={parts.cotton} position={[0.022, 0.026, 0.012]} scale={[1, 0.78, 1]}>
          <sphereGeometry args={[0.0085, 14, 10]} />
        </mesh>
      </group>
      {/* the warm light of the hall's lamps across the board, low enough to
          catch the cut letters and the weave */}
      <pointLight position={[0.85, 1.58, 0.95]} color="#ffd6a8" intensity={2.5} distance={3.6} decay={1.6} />

      {/* the board, leaning towards the visitor, and everything on it */}
      <group position-y={STAND.top} rotation-x={tilt}>
        <mesh material={teak} geometry={parts.boardGeo} />
        <mesh material={parts.clothMat} geometry={parts.clothGeo} />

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
          position={[0.385, CLOTH + 0.0028, B.d / 2 - LIP.d - 0.0015]} />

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
