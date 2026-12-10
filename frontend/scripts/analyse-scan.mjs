// Horizontal slice profile of a structure inside a photogrammetry scan (world space).
// Usage: node scripts/analyse-scan.mjs <in.gltf|glb> <cx> <cz> <half> [step]
import { NodeIO } from '@gltf-transform/core'
import { Matrix4, Vector3 } from 'three'

const [file, ...nums] = process.argv.slice(2)
const [cx, cz, half, step = 0.4] = nums.map(Number)
const doc = await new NodeIO().read(file)
const pts = []
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh()
  if (!mesh) continue
  const m = new Matrix4().fromArray(node.getWorldMatrix())
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    for (let i = 0; i < pos.getCount(); i++) {
      const p = new Vector3(...pos.getElement(i, [])).applyMatrix4(m)
      if (Math.abs(p.x - cx) < half && Math.abs(p.z - cz) < half) pts.push(p)
    }
  }
}
const pct = (arr, f) => arr[Math.floor(f * (arr.length - 1))]
const yMin = Math.min(...pts.map(p => p.y)), yMax = Math.max(...pts.map(p => p.y))
console.log('y range', yMin.toFixed(2), yMax.toFixed(2))
for (let y = yMin; y < yMax; y += step) {
  const s = pts.filter(p => p.y >= y && p.y < y + step)
  if (s.length < 20) continue
  const xs = s.map(p => p.x).sort((a, b) => a - b), zs = s.map(p => p.z).sort((a, b) => a - b)
  console.log(`y ${y.toFixed(2)}  n ${String(s.length).padStart(5)}  x ${pct(xs, 0.02).toFixed(2)}..${pct(xs, 0.98).toFixed(2)}  z ${pct(zs, 0.02).toFixed(2)}..${pct(zs, 0.98).toFixed(2)}`)
}
// Orientation of the upper half: angle that minimises the footprint area.
const up = pts.filter(p => p.y > yMin + (yMax - yMin) * 0.55)
let best = null
for (let a = -0.4; a <= 0.4; a += 0.01) {
  const c = Math.cos(a), s = Math.sin(a)
  const u = up.map(p => p.x * c - p.z * s).sort((x, y) => x - y), v = up.map(p => p.x * s + p.z * c).sort((x, y) => x - y)
  const area = (pct(u, 0.99) - pct(u, 0.01)) * (pct(v, 0.99) - pct(v, 0.01))
  if (!best || area < best.area) best = { a, area }
}
console.log('best yaw', best.a.toFixed(2), 'rad')
