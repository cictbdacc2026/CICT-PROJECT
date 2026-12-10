// Cuts one structure out of a photogrammetry scan and repacks only the texture
// charts it uses into a new, much smaller atlas.
// Usage: node scripts/crop-scan.mjs <in.gltf> <out.glb> <cx> <cz> <halfX> <halfZ> <yCut> [rotY] [tiltX] [tiltZ]
//   keeps triangles whose centroid lies in the box around (cx, cz) and above yCut;
//   the result is re-centred so (cx, yCut, cz) becomes the origin, turned by rotY,
//   then levelled by tiltX / tiltZ (radians) to stand the structure upright.
// Env: CUT="x0,x1,yTop" removes a doorway (output coordinates) through the whole
//   depth; FLOOR="yMax" drops upward-facing ground triangles below yMax;
//   KEEPX="x0,x1" keeps only that width (output coordinates).
import { NodeIO, Document } from '@gltf-transform/core'
import { Matrix3, Matrix4, Vector3 } from 'three'
import sharp from 'sharp'
import path from 'node:path'

const [input, output, ...nums] = process.argv.slice(2)
const [cx, cz, hx, hz, yCut, rotY = 0, tiltX = 0, tiltZ = 0] = nums.map(Number)
const CUT = process.env.CUT ? process.env.CUT.split(',').map(Number) : null
const FLOOR = process.env.FLOOR ? Number(process.env.FLOOR) : null
const KEEPX = process.env.KEEPX ? process.env.KEEPX.split(',').map(Number) : null
const PAD = 3

const io = new NodeIO()
const src = await io.read(input)

// Decoded source textures, keyed by texture object.
const textures = new Map()
async function decode(tex) {
  if (!textures.has(tex)) {
    const { data, info } = await sharp(Buffer.from(tex.getImage()), { limitInputPixels: false }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    textures.set(tex, { data, w: info.width, h: info.height, id: textures.size })
  }
  return textures.get(tex)
}

const tris = [] // { tex, v: [vertexKey x3] }
const verts = new Map() // key -> { p, n, uv }
let primId = 0
const rot = new Matrix4().makeRotationZ(tiltZ).multiply(new Matrix4().makeRotationX(tiltX)).multiply(new Matrix4().makeRotationY(rotY))
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh()
  if (!mesh) continue
  const m = new Matrix4().fromArray(node.getWorldMatrix())
  const nm = new Matrix3().getNormalMatrix(m)
  for (const prim of mesh.listPrimitives()) {
    const tex = await decode(prim.getMaterial().getBaseColorTexture())
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), T = prim.getAttribute('TEXCOORD_0')
    const idx = prim.getIndices().getArray()
    const world = i => new Vector3(...P.getElement(i, [])).applyMatrix4(m)
    const cache = new Map()
    const wp = i => { if (!cache.has(i)) cache.set(i, world(i)); return cache.get(i) }
    for (let t = 0; t < idx.length; t += 3) {
      const a = wp(idx[t]), b = wp(idx[t + 1]), c = wp(idx[t + 2])
      const gx = (a.x + b.x + c.x) / 3, gy = (a.y + b.y + c.y) / 3, gz = (a.z + b.z + c.z) / 3
      if (Math.abs(gx - cx) > hx || Math.abs(gz - cz) > hz || gy < yCut) continue
      if (CUT || FLOOR !== null || KEEPX) {
        const o = [a, b, c].map(v => v.clone().sub(new Vector3(cx, yCut, cz)).applyMatrix4(rot))
        const g = o[0].clone().add(o[1]).add(o[2]).divideScalar(3)
        if (CUT && g.x > CUT[0] && g.x < CUT[1] && g.y < CUT[2]) continue
        if (KEEPX && (g.x < KEEPX[0] || g.x > KEEPX[1])) continue
        if (FLOOR !== null && g.y < FLOOR) {
          const nrm = o[1].clone().sub(o[0]).cross(o[2].clone().sub(o[0])).normalize()
          if (Math.abs(nrm.y) > 0.8) continue
        }
      }
      const keys = [idx[t], idx[t + 1], idx[t + 2]].map(i => {
        const key = `${primId}:${i}`
        if (!verts.has(key)) {
          const p = wp(i).clone().sub(new Vector3(cx, yCut, cz)).applyMatrix4(rot)
          const n = new Vector3(...N.getElement(i, [])).applyMatrix3(nm).applyMatrix4(rot).normalize()
          verts.set(key, { p, n, uv: T.getElement(i, []) })
        }
        return key
      })
      tris.push({ tex, v: keys })
    }
    primId++
  }
}
console.log('kept triangles', tris.length, 'vertices', verts.size)

// Drop small floating pieces (stray foliage): keep geometric components with
// at least 2% of the triangles of the largest one.
{
  const pk = k => verts.get(k).p.toArray().map(n => Math.round(n * 2000)).join(',')
  const up = new Map()
  const f = k => { while (up.get(k) !== k) { up.set(k, up.get(up.get(k))); k = up.get(k) } return k }
  for (const t of tris) for (const k of t.v) { const p = pk(k); if (!up.has(p)) up.set(p, p) }
  for (const t of tris) { const [a, b, c] = t.v.map(pk); up.set(f(b), f(a)); up.set(f(c), f(a)) }
  const size = new Map()
  for (const t of tris) { const r = f(pk(t.v[0])); size.set(r, (size.get(r) || 0) + 1) }
  const max = Math.max(...size.values())
  const keep = tris.filter(t => size.get(f(pk(t.v[0]))) >= max * 0.02)
  const used = new Set(keep.flatMap(t => t.v))
  for (const k of [...verts.keys()]) if (!used.has(k)) verts.delete(k)
  console.log('components', size.size, 'kept triangles', keep.length)
  tris.length = 0
  tris.push(...keep)
}

// Charts: triangles connected through shared vertices.
const parent = new Map()
const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k) } return k }
for (const k of verts.keys()) parent.set(k, k)
for (const t of tris) { const r = find(t.v[0]); parent.set(find(t.v[1]), r); parent.set(find(t.v[2]), find(t.v[0])) }
const charts = new Map()
for (const t of tris) {
  const r = find(t.v[0])
  if (!charts.has(r)) charts.set(r, { tex: t.tex, keys: new Set(), x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })
  const c = charts.get(r)
  for (const k of t.v) {
    c.keys.add(k)
    const [u, v] = verts.get(k).uv
    c.x0 = Math.min(c.x0, u * t.tex.w); c.x1 = Math.max(c.x1, u * t.tex.w)
    c.y0 = Math.min(c.y0, v * t.tex.h); c.y1 = Math.max(c.y1, v * t.tex.h)
  }
}
const list = [...charts.values()].map(c => {
  c.x0 = Math.max(0, Math.floor(c.x0) - PAD); c.y0 = Math.max(0, Math.floor(c.y0) - PAD)
  c.x1 = Math.min(c.tex.w, Math.ceil(c.x1) + PAD); c.y1 = Math.min(c.tex.h, Math.ceil(c.y1) + PAD)
  c.w = c.x1 - c.x0; c.h = c.y1 - c.y0
  return c
})
const area = list.reduce((s, c) => s + c.w * c.h, 0)
console.log('charts', list.length, 'used texels', (area / 1e6).toFixed(1), 'M')

// Shelf packing.
const W = Math.ceil(Math.sqrt(area * 1.2) / 4) * 4
list.sort((a, b) => b.h - a.h)
let x = 0, y = 0, shelf = 0
for (const c of list) {
  if (x + c.w > W) { x = 0; y += shelf; shelf = 0 }
  c.dx = x; c.dy = y
  x += c.w; shelf = Math.max(shelf, c.h)
}
const H = y + shelf
console.log('atlas', W, 'x', H)

const out = Buffer.alloc(W * H * 3, 128)
for (const c of list) {
  for (let r = 0; r < c.h; r++) {
    const s = ((c.y0 + r) * c.tex.w + c.x0) * 3
    c.tex.data.copy(out, ((c.dy + r) * W + c.dx) * 3, s, s + c.w * 3)
  }
}

// Output document: one mesh, one material, one atlas.
const doc = new Document()
const buffer = doc.createBuffer()
const order = [...verts.keys()]
const index = new Map(order.map((k, i) => [k, i]))
const pos = new Float32Array(order.length * 3), nor = new Float32Array(order.length * 3), uv = new Float32Array(order.length * 2)
for (const c of list) {
  for (const k of c.keys) {
    const i = index.get(k), v = verts.get(k)
    pos.set(v.p.toArray(), i * 3); nor.set(v.n.toArray(), i * 3)
    uv[i * 2] = (v.uv[0] * c.tex.w - c.x0 + c.dx) / W
    uv[i * 2 + 1] = (v.uv[1] * c.tex.h - c.y0 + c.dy) / H
  }
}
const ind = new Uint32Array(tris.length * 3)
tris.forEach((t, i) => t.v.forEach((k, j) => { ind[i * 3 + j] = index.get(k) }))

const jpeg = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92 }).toBuffer()
const texture = doc.createTexture('atlas').setImage(jpeg).setMimeType('image/jpeg').setURI('atlas.jpg')
const material = doc.createMaterial(path.basename(output, '.glb')).setBaseColorTexture(texture).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true)
const prim = doc.createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buffer))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(ind).setBuffer(buffer))
  .setMaterial(material)
const meshOut = doc.createMesh('scan').addPrimitive(prim)
doc.createScene().addChild(doc.createNode('scan').setMesh(meshOut))
const b = new Vector3(Infinity, Infinity, Infinity), e = new Vector3(-Infinity, -Infinity, -Infinity)
for (const v of verts.values()) { b.min(v.p); e.max(v.p) }
console.log('bounds', b.toArray().map(n => n.toFixed(2)), e.toArray().map(n => n.toFixed(2)))
await io.write(output, doc)
