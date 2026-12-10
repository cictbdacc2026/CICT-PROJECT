import * as THREE from 'three'
import { makeCanvas, canvasTexture } from './canvasArt'

function seeded(seed) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 }
}

// Flowers and leaves for garlands and offerings: marigold heads, jasmine
// buds and mango leaves, drawn and shaped here once and shared.
// Marigold heads are ruffled balls about 6 cm across; their petals come from a
// small drawn texture (shade and bump), their colour from each instance.
let petalTex = null
export function petalTexture() {
  if (petalTex) return petalTex
  const W = 256, H = 128, c = makeCanvas(W, H), g = c.getContext('2d')
  g.fillStyle = '#8e8e8e'; g.fillRect(0, 0, W, H)
  const r = seeded(5)
  const frill = (rr, off) => {
    g.beginPath()
    for (let i = 0; i <= 14; i++) {
      const t = i / 14, th = Math.PI + t * Math.PI, wob = 1 + 0.14 * Math.sin(t * Math.PI * 7)
      const x = Math.cos(th) * rr * wob, y = off + Math.sin(th) * rr * 0.8 * wob
      if (i) g.lineTo(x, y); else g.moveTo(x, y)
    }
    g.closePath()
  }
  for (let k = 0; k < 1100; k++) {
    const x = r() * W, y = r() * H, rad = 3 + r() * 5, a = r() * Math.PI * 2, v = Math.round(185 + r() * 70)
    for (const ox of [-W, 0, W]) {
      g.save(); g.translate(x + ox, y); g.rotate(a)
      frill(rad * 1.08, 1.2); g.fillStyle = 'rgba(28,28,28,0.5)'; g.fill()
      frill(rad, 0); g.fillStyle = `rgb(${v},${v},${v})`; g.fill()
      g.restore()
    }
  }
  petalTex = canvasTexture(c)
  petalTex.wrapS = THREE.RepeatWrapping
  return petalTex
}

let flowerGeos = {}
export function marigoldGeometry(lite) {
  const key = lite ? 'lite' : 'full'
  if (flowerGeos[key]) return flowerGeos[key]
  const g = lite ? new THREE.SphereGeometry(1, 12, 8) : new THREE.SphereGeometry(1, 18, 12)
  const p = g.attributes.position, col = new Float32Array(p.count * 3), v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    const n1 = Math.sin(v.x * 9.1 + 0.4) * Math.sin(v.y * 8.3 + 1.1) * Math.sin(v.z * 9.7 + 2.3)
    const n2 = Math.sin(v.x * 15.3 + v.z * 3.1) * Math.sin(v.y * 14.7 + 0.9) * Math.sin(v.z * 16.1 + v.x * 2.0)
    const s = 0.62 * n1 + 0.38 * n2
    const rr = 1 + 0.14 * s
    p.setXYZ(i, v.x * rr, v.y * rr * 0.82, v.z * rr)
    const shade = 0.6 + 0.4 * (s * 0.5 + 0.5)
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = shade
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  flowerGeos[key] = g
  return g
}
// jasmine bud: a small closed white bud, pointed at its tip
export const budGeo = new THREE.LatheGeometry(
  [[0, 0], [0.35, 0.08], [0.48, 0.3], [0.44, 0.55], [0.3, 0.8], [0.12, 0.95], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y)), 8,
)

// mango leaf: lanceolate, glossy, with a pale midrib; drawn once
let mangoTex = null
export function mangoTexture() {
  if (mangoTex) return mangoTex
  const W = 64, H = 256, c = makeCanvas(W, H), g = c.getContext('2d')
  const outline = () => {
    g.beginPath(); g.moveTo(W / 2, 4)
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, half = Math.sin(Math.PI * Math.pow(t, 0.75)) * (W / 2 - 3) * (1 - 0.15 * t)
      g.lineTo(W / 2 + half, 4 + t * (H - 8))
    }
    for (let i = 40; i >= 0; i--) {
      const t = i / 40, half = Math.sin(Math.PI * Math.pow(t, 0.75)) * (W / 2 - 3) * (1 - 0.15 * t)
      g.lineTo(W / 2 - half, 4 + t * (H - 8))
    }
    g.closePath()
  }
  outline()
  const grad = g.createLinearGradient(0, 0, W, 0)
  grad.addColorStop(0, '#2d5418'); grad.addColorStop(0.45, '#4a7d27'); grad.addColorStop(0.55, '#4f8429'); grad.addColorStop(1, '#2a4f16')
  g.fillStyle = grad; g.fill()
  g.save(); outline(); g.clip()
  // lateral veins
  g.strokeStyle = 'rgba(160,190,100,0.35)'; g.lineWidth = 1
  for (let y = 22; y < H - 20; y += 11) {
    g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 + 12, y + 6, W - 4, y + 18); g.stroke()
    g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 - 12, y + 6, 4, y + 18); g.stroke()
  }
  // a touch of yellowing at the edges of some leaves is added per instance (colour)
  g.restore()
  g.strokeStyle = '#b7c77a'; g.lineWidth = 2.2
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H - 14); g.stroke()
  mangoTex = canvasTexture(c)
  return mangoTex
}
export function mangoLeafGeometry() {
  const L = 0.25, Wd = 0.075
  const g = new THREE.PlaneGeometry(Wd, L, 4, 8).translate(0, -L / 2, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), t = -y / L
    // folded along the midrib, and the tip curling forward
    p.setZ(i, -Math.abs(x) * 0.45 + 0.05 * t * t)
  }
  g.computeVertexNormals()
  return g
}
let mangoGeo = null
export const mangoLeaf = () => (mangoGeo ||= mangoLeafGeometry())

export const ORANGE = ['#f08a0b', '#ec7c08', '#f39a1c', '#e86f08', '#f28410']
export const YELLOW = ['#f6b912', '#f7c52a', '#f2ac0d', '#f5be1c']
export const ROSE = '#9a0f22'
export const LEAF_TONES = ['#ffffff', '#e8f0d8', '#f2f6e6', '#fff4cf', '#d9e6c3']


/** Marigold heads: petal shading and bump from the drawing, colour per instance. */
export const marigoldMaterial = (env = 1) => new THREE.MeshStandardMaterial({
  map: petalTexture(), bumpMap: petalTexture(), bumpScale: 1.6, vertexColors: true, roughness: 0.8, envMapIntensity: 0.35 * env,
})
export const mangoMaterial = (env = 1) => new THREE.MeshStandardMaterial({
  map: mangoTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.42, envMapIntensity: 0.6 * env,
})
