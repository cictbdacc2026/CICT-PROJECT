import { graphemes } from './canvasArt'
import { KICKER, TITLE, RULES, FOOT, NUMS, ALONG } from './Plaque'

// The notice board's face, painted on a canvas: a slab of polished black
// granite of the kind Tamil inscriptions are still cut on, its words incised
// and gilded. The words are the page copy (Plaque.jsx) in the page's fonts. As
// a texture on the slab it is lit by the scene, so the gilding and the polish
// catch the hall's light, and it can be read from across the floor.

const SANS = '"Noto Sans", "Noto Sans Tamil", "Segoe UI", sans-serif'
const DISPLAY = '"Cormorant Garamond", "Tamil Display", "Noto Serif Tamil", Georgia, serif'

// gilding on black stone: one gold, in a few strengths
export const BOARD = {
  ground: '#151413',
  title: '#f1dba4',
  head: '#ebcf90',
  body: '#dccdae',
  gold: '#d3a95a',
  dim: '#b0915a',
  line: 'rgba(196, 156, 84, 0.5)',
}

// the faces and the letters each language needs, before painting
export async function plaqueFontsReady() {
  if (!document.fonts?.load) return
  try {
    await Promise.all([
      document.fonts.load(`600 40px ${DISPLAY}`, 'Aa'),
      document.fonts.load(`600 40px ${DISPLAY}`, 'நல்ல'),
      document.fonts.load(`500 40px ${SANS}`, 'Aa'),
      document.fonts.load(`600 40px ${SANS}`, 'Aa'),
      document.fonts.load(`500 40px ${SANS}`, 'கல்'),
      document.fonts.load(`600 40px ${SANS}`, 'கல்1234'),
    ])
  } catch { /* paint with what there is */ }
}

// Lines of at most `max` pixels: broken between words, and inside a word (by
// grapheme, so no Tamil letter is split) only when the word alone is too long.
function wrap(g, text, max) {
  const out = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word
    if (g.measureText(test).width <= max) { line = test; continue }
    if (line) out.push(line)
    if (g.measureText(word).width <= max) { line = word; continue }
    let part = ''
    for (const ch of graphemes(word)) {
      if (g.measureText(part + ch).width > max && part) { out.push(part); part = ch } else part += ch
    }
    line = part
  }
  if (line) out.push(line)
  return out
}

// Text cut into the stone and gilded: the lower lip of the cut catches the
// light, the upper wall is in shadow, the gold lies in the bottom.
function incise(g, text, x, y, size, fill) {
  const d = Math.max(1, size * 0.028)
  g.fillStyle = 'rgba(255, 236, 196, 0.16)'; g.fillText(text, x + d * 0.5, y + d)
  g.fillStyle = 'rgba(0, 0, 0, 0.9)'; g.fillText(text, x - d * 0.4, y - d * 0.8)
  g.fillStyle = fill; g.fillText(text, x, y)
}

// a cut line, with the same light and shade as the letters
function cutRect(g, x, y, w, h, fill, alpha = 1) {
  const d = Math.max(1, h * 0.6)
  g.globalAlpha = alpha
  g.fillStyle = 'rgba(0, 0, 0, 0.85)'; g.fillRect(x - d * 0.3, y - d * 0.6, w, h)
  g.fillStyle = fill; g.fillRect(x, y, w, h)
  g.globalAlpha = 1
}

// the aytham, ஃ: three dots, one over two, set between two cut lines
function aytham(g, cx, cy, s, fill) {
  g.fillStyle = fill
  for (const [dx, dy] of [[0, -0.62], [-0.7, 0.42], [0.7, 0.42]]) {
    g.beginPath(); g.arc(cx + dx * s, cy + dy * s, s * 0.32, 0, Math.PI * 2); g.fill()
  }
}

// a rectangle whose corners are cut in as quarter circles
function notchedRect(g, x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.lineTo(x + w - r, y); g.arc(x + w, y, r, Math.PI, Math.PI / 2, true)
  g.lineTo(x + w, y + h - r); g.arc(x + w, y + h, r, -Math.PI / 2, -Math.PI, true)
  g.lineTo(x + r, y + h); g.arc(x, y + h, r, 0, -Math.PI / 2, true)
  g.lineTo(x, y + r); g.arc(x, y, r, Math.PI / 2, 0, true)
  g.closePath()
}

// Lays the copy out at scale k; returns whether it fits and a painter.
function layout(g, W, H, lang, k) {
  const ta = lang === 'ta'
  const pick = ([en, tm]) => (ta ? tm : en)
  const f = W * 0.0101 * k // the body size; everything else is set from it
  const x0 = W * 0.08, x1 = W * 0.92, cx = W / 2
  const cw = x1 - x0
  const ops = []
  let y = H * 0.125

  // the heading, centred: kicker, title, and the aytham between two lines
  const kick = ta ? pick(KICKER) : pick(KICKER).toUpperCase()
  const kickSize = (ta ? 0.95 : 0.84) * f
  const kickY = y + kickSize
  const spacing = ta ? 0 : 0.3 * kickSize
  ops.push(() => {
    g.font = `600 ${kickSize}px ${SANS}`; g.letterSpacing = `${spacing}px`; g.textAlign = 'center'
    incise(g, kick, cx + spacing / 2, kickY, kickSize, BOARD.dim)
    g.letterSpacing = '0px'
  })
  y += kickSize * 1.75
  const titleSize = (ta ? 2.0 : 2.5) * f
  g.font = `600 ${titleSize}px ${DISPLAY}`
  const titleLines = wrap(g, pick(TITLE), cw * 0.8)
  const titleLH = titleSize * (ta ? 1.3 : 1.1)
  const titleTop = y
  ops.push(() => {
    g.font = `600 ${titleSize}px ${DISPLAY}`; g.textAlign = 'center'
    titleLines.forEach((l, i) => incise(g, l, cx, titleTop + titleSize * 0.92 + i * titleLH, titleSize, BOARD.title))
  })
  y += titleLines.length * titleLH + 0.55 * f
  const markY = y + 0.5 * f
  ops.push(() => {
    const s = 0.42 * f, half = W * 0.13, gap = 1.6 * f, t = Math.max(1.5, 0.075 * f)
    cutRect(g, cx - half, markY, half - gap, t, BOARD.gold, 0.75)
    cutRect(g, cx + gap, markY, half - gap, t, BOARD.gold, 0.75)
    aytham(g, cx, markY + t / 2, s, BOARD.gold)
  })
  y = markY + 2.1 * f

  // the four rules in columns, cut lines between them; each opens with its
  // number in a ring, its heading beside it
  const gap = 2.6 * f
  const colW = (cw - gap * 3) / 4
  const ring = 2.5 * f
  const headSize = (ta ? 1.0 : 1.1) * f, bodySize = (ta ? 0.9 : 0.95) * f
  const headLH = headSize * (ta ? 1.45 : 1.25), bodyLH = bodySize * (ta ? 1.62 : 1.55)
  const headFont = `600 ${headSize}px ${SANS}`, bodyFont = `500 ${bodySize}px ${SANS}`
  const headX = ring + 0.75 * f
  const colsTop = y
  let colsH = 0
  RULES.forEach((r, i) => {
    const colX = x0 + i * (colW + gap)
    g.font = headFont
    const head = wrap(g, pick(r.head), colW - headX)
    g.font = bodyFont
    const body = wrap(g, pick(r.body), colW)
    const headH = (head.length - 1) * headLH + headSize
    const headTop = colsTop + Math.max(0, (ring - headH) / 2)
    const bodyTop = Math.max(colsTop + ring, headTop + headH) + 0.95 * f
    colsH = Math.max(colsH, bodyTop - colsTop + (body.length - 1) * bodyLH + bodySize * 1.1)
    ops.push(() => {
      // the ring and the number in it
      const rc = { x: colX + ring / 2, y: colsTop + ring / 2 }
      g.lineWidth = Math.max(1.5, 0.07 * f)
      g.strokeStyle = 'rgba(0, 0, 0, 0.85)'
      g.beginPath(); g.arc(rc.x - 0.03 * f, rc.y - 0.05 * f, ring / 2 - 0.08 * f, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = BOARD.gold
      g.beginPath(); g.arc(rc.x, rc.y, ring / 2 - 0.08 * f, 0, Math.PI * 2); g.stroke()
      const n = 1.3 * f
      g.font = `600 ${n}px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'
      incise(g, NUMS[i], rc.x, rc.y + 0.06 * f, n, BOARD.gold)
      g.textBaseline = 'alphabetic'; g.textAlign = 'left'
      g.font = headFont
      head.forEach((l, j) => incise(g, l, colX + headX, headTop + headSize * 0.86 + j * headLH, headSize, BOARD.head))
      g.font = bodyFont
      body.forEach((l, j) => incise(g, l, colX, bodyTop + bodySize + j * bodyLH, bodySize, BOARD.body))
    })
  })
  ops.push(() => {
    for (let i = 1; i < 4; i++) {
      const lx = x0 + i * (colW + gap) - gap / 2
      cutRect(g, lx, colsTop + 0.2 * f, Math.max(1.5, 0.06 * f), colsH - 0.4 * f, BOARD.gold, 0.32)
    }
  })
  y = colsTop + colsH

  // the way on, centred at the foot under a cut line
  const footSize = 0.9 * f
  const footY = H * 0.885
  const ruleY = footY - footSize * 1.9
  ops.push(() => {
    cutRect(g, x0, ruleY, cw, Math.max(1.5, 0.06 * f), BOARD.gold, 0.32)
    g.font = `500 ${footSize}px ${SANS}`; g.textAlign = 'left'
    const text = pick(FOOT)
    const tw = g.measureText(text).width, cue = footSize * 1.3
    const sx = cx - (tw + cue) / 2
    incise(g, text, sx + cue, footY, footSize, BOARD.body)
    // a small chevron pointing on
    const s = footSize * 0.34, ccx = sx + footSize * 0.4, ccy = footY - footSize * 0.4
    g.strokeStyle = BOARD.gold; g.lineWidth = Math.max(2, footSize * 0.11); g.lineCap = 'round'; g.lineJoin = 'round'
    g.beginPath(); g.moveTo(ccx - s, ccy - s * 0.5); g.lineTo(ccx, ccy + s * 0.5); g.lineTo(ccx + s, ccy - s * 0.5); g.stroke()
  })
  return { fits: y <= ruleY - footSize * 1.2, ops }
}

// The face read along its length (narrow screens: path.js): the words in five
// panels side by side inside the inlay, the heading and the four rules, as
// the page copy sets them over the face (temple3d.css, [data-pan]), with the
// same measures, so that as the copy comes up over the painted words on the
// way in they lie in the same places. Sizes in units of the copy's box (the
// face, a hair inside its edge), as the copy's container units are.
function panLayout(g, W, H, lang) {
  const ta = lang === 'ta'
  const pick = ([en, tm]) => (ta ? tm : en)
  const ex = W * 0.012 / 4.4, ey = H * 0.012 / 2.0
  const cqw = (W - 2 * ex) / 100, cqh = (H - 2 * ey) / 100
  const f = 1.04 * cqw
  const left = ex + 2.285 * cqw, top = ey + 5.06 * cqh, bottom = H - ey - 5.06 * cqh
  const pw = (W - 2 * left) / PANELS, pad = 1.6 * cqw, inner = pw - 2 * pad
  const ops = []
  // a line's baseline in a line box `lh` high, for type `size` px
  const base = (y, lh, size) => y + (lh - size) / 2 + 0.86 * size

  // the heading's panel, its contents centred up and down
  {
    const cx = left + pw / 2
    const kick = ta ? pick(KICKER) : pick(KICKER).toUpperCase()
    const kickSize = 0.78 * f, kickLH = kickSize * 1.5, spacing = ta ? 0 : 0.3 * kickSize
    g.font = `600 ${kickSize}px ${SANS}`; g.letterSpacing = `${spacing}px`
    const kickLines = wrap(g, kick, inner)
    g.letterSpacing = '0px'
    const titleSize = (ta ? 1.9 : 2.15) * f, titleLH = titleSize * (ta ? 1.2 : 1.08)
    g.font = `600 ${titleSize}px ${DISPLAY}`
    const titleLines = wrap(g, pick(TITLE), inner)
    const gap = 0.4 * f, markH = 0.9 * f * 0.84, markTop = 0.45 * f
    const alongSize = 0.88 * f, alongLH = alongSize * 1.4, cue = 0.55 * alongSize, cueGap = 0.65 * alongSize
    g.font = `500 ${alongSize}px ${SANS}`
    // (the chevron kept on the line of the last word, as in the page copy)
    let alongLines = wrap(g, pick(ALONG), inner)
    if (g.measureText(alongLines[alongLines.length - 1]).width + cueGap + cue > inner) alongLines = wrap(g, pick(ALONG), inner - cueGap - cue)
    const h = kickLines.length * kickLH + gap + titleLines.length * titleLH + gap + markTop + markH + gap + 2.2 * f + alongLines.length * alongLH
    let y = (top + bottom) / 2 - h / 2
    const kickY = y; y += kickLines.length * kickLH + gap
    const titleY = y; y += titleLines.length * titleLH + gap + markTop
    const markY = y + markH / 2; y += markH + gap + 2.2 * f
    const alongY = y
    ops.push(() => {
      g.textAlign = 'center'
      g.font = `600 ${kickSize}px ${SANS}`; g.letterSpacing = `${spacing}px`
      kickLines.forEach((l, i) => incise(g, l, cx + spacing / 2, base(kickY + i * kickLH, kickLH, kickSize), kickSize, BOARD.dim))
      g.letterSpacing = '0px'
      g.font = `600 ${titleSize}px ${DISPLAY}`
      titleLines.forEach((l, i) => incise(g, l, cx, base(titleY + i * titleLH, titleLH, titleSize), titleSize, BOARD.title))
      const s = 0.36 * f, half = 3.2 * 0.9 * f + 0.7 * 0.9 * f + 0.5 * f, t = Math.max(1.5, 0.07 * f)
      cutRect(g, cx - half, markY, 3.2 * 0.9 * f, t, BOARD.gold, 0.75)
      cutRect(g, cx + half - 3.2 * 0.9 * f, markY, 3.2 * 0.9 * f, t, BOARD.gold, 0.75)
      aytham(g, cx, markY + t / 2, s, BOARD.gold)
      // the cue to read on: the words, centred, and after the last of them a
      // chevron pointing along the slab
      g.font = `500 ${alongSize}px ${SANS}`; g.textAlign = 'left'
      let endX = cx, endY = alongY
      alongLines.forEach((l, i) => {
        const last = i === alongLines.length - 1
        const w = g.measureText(l).width + (last ? cueGap + cue : 0)
        const sx = cx - w / 2
        incise(g, l, sx, base(alongY + i * alongLH, alongLH, alongSize), alongSize, BOARD.body)
        if (last) { endX = sx + g.measureText(l).width; endY = alongY + i * alongLH }
      })
      const ccx = endX + cueGap + cue * 0.35, ccy = endY + alongLH / 2, c = cue * 0.5
      g.strokeStyle = BOARD.gold; g.lineWidth = Math.max(1.5, 0.1 * alongSize); g.lineCap = 'round'; g.lineJoin = 'round'
      g.beginPath(); g.moveTo(ccx - c * 0.5, ccy - c); g.lineTo(ccx + c * 0.5, ccy); g.lineTo(ccx - c * 0.5, ccy + c); g.stroke()
    })
  }

  // the way on, at the foot of the last panel, under a cut line
  const footSize = 0.86 * f, footLH = footSize * 1.45, footCue = 0.7 * footSize, footGap = 0.8 * footSize
  g.font = `500 ${footSize}px ${SANS}`
  const footLines = wrap(g, pick(FOOT), inner - footCue - footGap)
  const footH = 0.85 * footSize + footLines.length * footLH + 0.3 * footSize
  const footTop = bottom - footH
  {
    const x = left + 4 * pw + pad
    ops.push(() => {
      cutRect(g, x, footTop, inner, Math.max(1.5, 0.06 * f), BOARD.gold, 0.32)
      g.font = `500 ${footSize}px ${SANS}`; g.textAlign = 'left'
      const ty = footTop + 0.85 * footSize
      footLines.forEach((l, i) => incise(g, l, x + footCue + footGap, base(ty + i * footLH, footLH, footSize), footSize, BOARD.body))
      const s = footCue * 0.48, ccx = x + footCue / 2, ccy = ty + footLH / 2 - s * 0.2
      g.strokeStyle = BOARD.gold; g.lineWidth = Math.max(1.5, footSize * 0.1); g.lineCap = 'round'; g.lineJoin = 'round'
      g.beginPath(); g.moveTo(ccx - s, ccy - s * 0.5); g.lineTo(ccx, ccy + s * 0.5); g.lineTo(ccx + s, ccy - s * 0.5); g.stroke()
    })
  }

  // the four rules, one to a panel: the number in its ring with the heading
  // beside it, the words below; cut lines between the panels
  const ring = 2.5 * f, headSize = (ta ? 1.04 : 1.12) * f, bodySize = (ta ? 0.92 : 0.97) * f
  const headLH = headSize * (ta ? 1.45 : 1.3), bodyLH = bodySize * (ta ? 1.66 : 1.62)
  const headFont = `600 ${headSize}px ${SANS}`, bodyFont = `500 ${bodySize}px ${SANS}`
  const headX = ring + 0.75 * f
  const rowTop = top, rowBottom = bottom - footH
  // the rules start level with one another, together a little above the
  // middle; in each the heading is centred on the ring, the words below
  const sets = RULES.map(r => {
    g.font = headFont
    const head = wrap(g, pick(r.head), inner - headX)
    g.font = bodyFont
    const body = wrap(g, pick(r.body), inner)
    const row1 = Math.max(ring, head.length * headLH)
    return { head, body, row1, h: row1 + 1.05 * bodySize + body.length * bodyLH }
  })
  const areaTop = rowTop + 2 * cqh, areaBottom = rowBottom - 7 * cqh
  const y0 = areaTop + (areaBottom - areaTop - Math.max(...sets.map(t => t.h))) / 2
  sets.forEach(({ head, body, row1 }, i) => {
    const px = left + (i + 1) * pw, x = px + pad
    const headH = head.length * headLH
    const headTop = y0 + (row1 - headH) / 2
    const bodyTop = y0 + row1 + 1.05 * bodySize
    ops.push(() => {
      const rc = { x: x + ring / 2, y: y0 + row1 / 2 }
      g.lineWidth = Math.max(1.5, 0.06 * f)
      g.strokeStyle = 'rgba(0, 0, 0, 0.85)'
      g.beginPath(); g.arc(rc.x - 0.03 * f, rc.y - 0.05 * f, ring / 2 - 0.06 * f, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = BOARD.gold
      g.beginPath(); g.arc(rc.x, rc.y, ring / 2 - 0.06 * f, 0, Math.PI * 2); g.stroke()
      g.font = `600 ${f}px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'
      incise(g, NUMS[i], rc.x, rc.y + 0.05 * f, f, BOARD.gold)
      g.textBaseline = 'alphabetic'; g.textAlign = 'left'
      g.font = headFont
      head.forEach((l, j) => incise(g, l, x + headX, base(headTop + j * headLH, headLH, headSize), headSize, BOARD.head))
      g.font = bodyFont
      body.forEach((l, j) => incise(g, l, x, base(bodyTop + j * bodyLH, bodyLH, bodySize), bodySize, BOARD.body))
      cutRect(g, px, rowTop + 3.2 * cqh, Math.max(1.5, 0.06 * f), rowBottom - rowTop - 6.4 * cqh, BOARD.gold, 0.34)
    })
  })
  return { fits: true, ops }
}
const PANELS = 5

// Paints the whole face on `canvas` (its width : height is the slab's): the
// four rules in columns under the heading, or (`pan`) in panels side by side.
export function drawPlaque(canvas, lang, pan = false) {
  const g = canvas.getContext('2d')
  const W = canvas.width, H = canvas.height
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'

  // the stone: near-black granite, faint clouds in it and a fine sparkle of
  // feldspar, polished, so a soft sheen runs across it
  g.fillStyle = BOARD.ground; g.fillRect(0, 0, W, H)
  let seed = 11
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  for (let i = 0; i < 46; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(52, 49, 46, 0.09)' : 'rgba(0, 0, 0, 0.12)'
    g.beginPath(); g.ellipse(rnd() * W, rnd() * H, (0.05 + rnd() * 0.14) * W, (0.05 + rnd() * 0.12) * H, rnd() * 3, 0, Math.PI * 2); g.fill()
  }
  const grain = Math.max(1, W / 2048)
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rnd() > 0.82 ? 'rgba(170, 164, 156, 0.22)' : 'rgba(70, 66, 62, 0.35)'
    g.fillRect(rnd() * W, rnd() * H, grain, grain)
  }
  const sheen = g.createLinearGradient(0, 0, W, H)
  sheen.addColorStop(0, 'rgba(255,255,255,0)'); sheen.addColorStop(0.36, 'rgba(255,255,255,0.035)')
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(255,255,255,0.015)')
  g.fillStyle = sheen; g.fillRect(0, 0, W, H)

  // the border: a cut line, and inside it a gilded one with its corners cut in
  const b1 = H * 0.036, b2 = H * 0.056, r = H * 0.032
  g.strokeStyle = 'rgba(196, 156, 84, 0.45)'; g.lineWidth = Math.max(1.5, H * 0.0026)
  g.strokeRect(b1, b1, W - 2 * b1, H - 2 * b1)
  g.strokeStyle = 'rgba(0, 0, 0, 0.8)'; g.lineWidth = Math.max(2, H * 0.0042)
  notchedRect(g, b2 - 1, b2 - 1.5, W - 2 * b2, H - 2 * b2, r); g.stroke()
  g.strokeStyle = BOARD.gold
  notchedRect(g, b2, b2, W - 2 * b2, H - 2 * b2, r); g.stroke()
  g.fillStyle = BOARD.gold
  for (const [x, y] of [[b2, b2], [W - b2, b2], [W - b2, H - b2], [b2, H - b2]]) {
    g.beginPath(); g.arc(x, y, r * 0.28, 0, Math.PI * 2); g.fill()
  }

  // the words, as large as fits
  if (pan) {
    panLayout(g, W, H, lang).ops.forEach(op => op())
    g.textAlign = 'left'
    return
  }
  let k = 1.4, plan = layout(g, W, H, lang, k)
  for (let i = 0; i < 16 && !plan.fits; i++) { k *= 0.95; plan = layout(g, W, H, lang, k) }
  plan.ops.forEach(op => op())
  g.textAlign = 'left'
}
