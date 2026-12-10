import * as THREE from 'three'
import { aniso } from './device'

// Textures drawn at runtime on 2D canvases. The browser shapes Tamil text
// correctly here, which WebGL text renderers do not.

export const TAMIL_FONT = '"Noto Serif Tamil", "Noto Sans Tamil", "Nirmala UI", serif'
export const POEM = ['யாதும் ஊரே யாவரும் கேளிர்', 'தீதும் நன்றும் பிறர்தர வாரா']
export const KURAL = ['அகர முதல எழுத்தெல்லாம் ஆதி', 'பகவன் முதற்றே உலகு']

export async function fontsReady() {
  try {
    await Promise.all([
      document.fonts.load(`700 64px ${TAMIL_FONT}`),
      document.fonts.load(`600 64px ${TAMIL_FONT}`),
      document.fonts.load('500 64px "Noto Sans Tamil"'),
    ])
  } catch { /* fall back to system Tamil fonts */ }
}

export function graphemes(text) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    return [...new Intl.Segmenter('ta', { granularity: 'grapheme' }).segment(text)].map(s => s.segment)
  }
  return Array.from(text)
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  return c
}

export function canvasTexture(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = aniso(4)
  return t
}

// Fine-grained temple granite: grey ground with black, white and rose
// feldspar specks and a faint large-scale cloud. Generated, so nothing to download.
let granite = null
export function graniteSpeckle() {
  if (granite) return granite
  const S = 512, c = makeCanvas(S, S), g = c.getContext('2d')
  g.fillStyle = '#9c968c'; g.fillRect(0, 0, S, S)
  let seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  for (let k = 0; k < 60; k++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(70,66,60,0.06)' : 'rgba(200,194,184,0.06)'
    g.beginPath(); g.arc(rnd() * S, rnd() * S, 30 + rnd() * 90, 0, Math.PI * 2); g.fill()
  }
  const specks = [['#2b2824', 2600, 1.6], ['#e9e4da', 2200, 1.4], ['#b79a8c', 700, 1.5], ['#5d5750', 3000, 1.1]]
  for (const [col, n, r] of specks) {
    g.fillStyle = col
    for (let k = 0; k < n; k++) { g.beginPath(); g.arc(rnd() * S, rnd() * S, r * (0.5 + rnd()), 0, Math.PI * 2); g.fill() }
  }
  granite = canvasTexture(c)
  granite.wrapS = granite.wrapT = THREE.RepeatWrapping
  return granite
}

export function jaaliTexture() {
  const c = makeCanvas(128, 256)
  const g = c.getContext('2d')
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 256)
  g.fillStyle = '#fff'
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
    g.beginPath(); g.arc(16 + x * 32, 16 + y * 32, 9, 0, Math.PI * 2); g.fill()
  }
  return canvasTexture(c, false)
}

// Soft vertical beam for light shafts.
export function beamTexture() {
  const c = makeCanvas(64, 256)
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, 'rgba(255,236,200,0.55)')
  grad.addColorStop(1, 'rgba(255,236,200,0)')
  g.fillStyle = grad; g.fillRect(0, 0, 64, 256)
  const side = g.createLinearGradient(0, 0, 64, 0)
  side.addColorStop(0, 'rgba(0,0,0,1)'); side.addColorStop(0.3, 'rgba(0,0,0,0)')
  side.addColorStop(0.7, 'rgba(0,0,0,0)'); side.addColorStop(1, 'rgba(0,0,0,1)')
  g.globalCompositeOperation = 'destination-out'
  g.fillStyle = side; g.fillRect(0, 0, 64, 256)
  return canvasTexture(c)
}

/* ── Kolam ─────────────────────────────────────────────────────────── */

// Sikku (pulli) kolam: one continuous line that weaves diagonally between the
// dots of an N×N grid and turns back at the border and at "mirrors" placed
// between some dots. Mirrors are chosen with four-fold symmetry and the layout
// is kept only if the line closes as a single loop, as a hand-drawn one does.
const K_N = 7
function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
// Coordinates are in half steps: dots sit at even (X, Y), crossing points
// (where the line passes between two dots) have X + Y odd, and the border runs
// along X or Y = -1 and 2n - 1.
function traceKolam(n, mirrors) {
  const lo = -1, hi = 2 * n - 1
  const turn = (X, Y, dx, dy) => {
    if (X === lo || X === hi) return [-dx, dy]
    if (Y === lo || Y === hi) return [dx, -dy]
    const m = mirrors.get(`${X},${Y}`)
    return m === 'x' ? [-dx, dy] : m === 'y' ? [dx, -dy] : [dx, dy]
  }
  const segs = []
  for (let X = lo; X <= hi; X++) for (let Y = lo; Y <= hi; Y++) {
    if (Math.abs(X + Y) % 2 !== 1) continue
    for (const [dx, dy] of [[1, 1], [1, -1]]) {
      const X2 = X + dx, Y2 = Y + dy
      if (X2 >= lo && X2 <= hi && Y2 >= lo && Y2 <= hi) segs.push([X, Y, dx, dy])
    }
  }
  const done = new Set()
  const curves = []
  for (const [X0, Y0, dx0, dy0] of segs) {
    if (done.has(`${2 * X0 + dx0},${2 * Y0 + dy0}`)) continue
    let X = X0, Y = Y0, dx = dx0, dy = dy0, guard = 0
    const pts = []
    do {
      pts.push([X / 2, Y / 2])
      done.add(`${2 * X + dx},${2 * Y + dy}`)
      X += dx; Y += dy
      ;[dx, dy] = turn(X, Y, dx, dy)
    } while (!(X === X0 && Y === Y0 && dx === dx0 && dy === dy0) && ++guard < 10000)
    curves.push(pts)
  }
  return curves
}

function designKolam() {
  const n = K_N, C = n - 1
  const rnd = mulberry(1192)
  const inner = []
  for (let X = 0; X <= 2 * n - 2; X++) for (let Y = 0; Y <= 2 * n - 2; Y++) if ((X + Y) % 2 === 1) inner.push([X, Y])
  const rot = ([X, Y]) => [C - (Y - C), C + (X - C)]
  for (let attempt = 0; attempt < 4000; attempt++) {
    const mirrors = new Map()
    for (const p of inner) {
      if (mirrors.has(`${p[0]},${p[1]}`)) continue
      const r = rnd()
      let t = r < 0.8 ? null : r < 0.9 ? 'x' : 'y'
      let q = p
      for (let k = 0; k < 4; k++) {
        mirrors.set(`${q[0]},${q[1]}`, t)
        q = rot(q); t = t === 'x' ? 'y' : t === 'y' ? 'x' : null
      }
    }
    const curves = traceKolam(n, mirrors)
    if (curves.length === 1) return curves[0]
  }
  return traceKolam(n, new Map())[0]
}

let KOLAM_PATH = null
function kolamPolyline() {
  if (KOLAM_PATH) return KOLAM_PATH
  const pts = designKolam()
  const out = []
  const L = pts.length
  // quadratic curves through segment midpoints, crossing points as controls
  for (let i = 0; i < L; i++) {
    const a = pts[i], b = pts[(i + 1) % L], cpt = pts[(i + 2) % L]
    const m0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m1 = [(b[0] + cpt[0]) / 2, (b[1] + cpt[1]) / 2]
    for (let s = 0; s < 6; s++) {
      const t = s / 6, u = 1 - t
      out.push([u * u * m0[0] + 2 * u * t * b[0] + t * t * m1[0], u * u * m0[1] + 2 * u * t * b[1] + t * t * m1[1]])
    }
  }
  out.push(out[0])
  KOLAM_PATH = out
  return out
}

export function drawKolam(canvas, reveal) {
  const g = canvas.getContext('2d')
  const W = canvas.width
  const step = W / (K_N + 0.6)
  const P = ([x, y]) => [(x + 0.8) * step, (y + 0.8) * step]
  g.clearRect(0, 0, W, W)
  g.save()
  g.lineCap = 'round'; g.lineJoin = 'round'
  g.strokeStyle = '#f5f2ea'; g.fillStyle = '#f5f2ea'
  g.shadowColor = 'rgba(255,255,255,0.45)'; g.shadowBlur = 5
  // the dots go down first
  g.globalAlpha = Math.min(1, 0.4 + reveal * 3)
  for (let i = 0; i < K_N; i++) for (let j = 0; j < K_N; j++) {
    const [x, y] = P([i, j])
    g.beginPath(); g.arc(x, y, step * 0.075, 0, Math.PI * 2); g.fill()
  }
  g.globalAlpha = 1
  const line = kolamPolyline()
  const upto = Math.floor(reveal * (line.length - 1))
  if (upto > 0) {
    g.lineWidth = step * 0.095
    g.beginPath()
    g.moveTo(...P(line[0]))
    for (let i = 1; i <= upto; i++) g.lineTo(...P(line[i]))
    g.stroke()
  }
  g.restore()
}
