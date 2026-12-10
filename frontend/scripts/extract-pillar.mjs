// Keeps one carved pillar from the Zenodo "Hindu Temple Pillar" scan (CC BY 4.0),
// which ships as a grid of identical pillars, and re-centres it on the origin.
// Usage: node scripts/extract-pillar.mjs <in.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core'
import { prune, dedup, flatten, getBounds } from '@gltf-transform/functions'

const [input, output] = process.argv.slice(2)
const io = new NodeIO()
const doc = await io.read(input)
const root = doc.getRoot()
await doc.transform(flatten())

const meshNodes = root.listNodes().filter(n => n.getMesh())
const bounds = meshNodes.map(n => ({ n, b: getBounds(n) }))
// Pillars stand on a grid: group mesh nodes by their bounding-box centre on the ground plane.
const key = ({ b }) => `${Math.round((b.min[0] + b.max[0]) / 2 * 2)}:${Math.round((b.min[2] + b.max[2]) / 2 * 2)}`
const groups = new Map()
for (const item of bounds) {
  const k = key(item)
  if (!groups.has(k)) groups.set(k, [])
  groups.get(k).push(item)
}
console.log('mesh nodes', meshNodes.length, 'groups', groups.size)
const keep = [...groups.values()][0]
const keepSet = new Set(keep.map(i => i.n))
for (const n of meshNodes) if (!keepSet.has(n)) n.dispose()

const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
for (const { b } of keep) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], b.min[i]); max[i] = Math.max(max[i], b.max[i]) }
const offset = [-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2]
for (const n of keepSet) {
  const t = n.getTranslation()
  n.setTranslation([t[0] + offset[0], t[1] + offset[1], t[2] + offset[2]])
}
console.log('pillar size', max.map((v, i) => (v - min[i]).toFixed(3)).join(' x '))
await doc.transform(prune(), dedup())
await io.write(output, doc)
