import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useGLTF } from '@react-three/drei'
import { LIGHT_ASSETS, SAVE_DATA } from './device'
import { sunShadow } from './sunShadow'

// Scanned and modelled assets in public/models (compressed with meshopt).
// Sources and licences are recorded in frontend/CREDITS.md (not shown on the site).
// Light devices get the _s files: the same geometry, textures at half the size
// (a quarter of the graphics memory). Not the scanned gopuram: one photograph
// covers the whole tower, and the walk comes so close to it that on a phone
// the half-size one goes soft while the stone round it stays sharp. So every
// device has the 2048 one (and some the 4096: Gopuram3D.jsx); only with data
// saver on, the 1024. index.html preloads it by the same rule, when it is the
// one shown (GOPURAM_STYLE, below).
const base = import.meta.env.BASE_URL
const s = LIGHT_ASSETS ? '_s' : ''
export const MODEL = {
  pillar: `${base}models/pillar.glb`, // Hindu Temple Pillar, Zenodo 10272130, CC BY 4.0
  gopuram: `${base}models/gopuram${SAVE_DATA ? '_s' : ''}.glb`, // Uthirakosamangai temple, Archéomatique, Sketchfab, CC BY-NC 4.0
  gopuram4k: `${base}models/gopuram_4k.webp`,
  tree2: `${base}models/island_tree_02.glb`, // Poly Haven, CC0
  palm: `${base}models/palm${s}.glb`, // "Coconut Palm", evolveduk, Sketchfab, CC BY 4.0
  frangipani: `${base}models/frangipani${s}.glb`, // "Realistic HD Frangipani tree (1/50)", PlantCatalog, Sketchfab, CC BY 4.0
  lion: `${base}models/lion${s}.glb`, // "Patan Dhoka Lion - Nepal Heritage", Dystopia, Sketchfab, CC BY-NC 4.0
}

// Meshopt-compressed files store attributes as normalised integers; transforming
// them in place would clamp the values, so copy them to Float32 first.
function toFloat(src) {
  const g = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(src.attributes)) {
    const out = new Float32Array(attr.count * attr.itemSize)
    for (let i = 0; i < attr.count; i++) {
      for (let c = 0; c < attr.itemSize; c++) out[i * attr.itemSize + c] = attr.getComponent(i, c)
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, attr.itemSize))
  }
  if (src.index) g.setIndex(src.index.clone())
  return g
}

/** First mesh of a GLB, baked into one geometry in model space. */
// Box-projected UVs (1 unit = 1 m of texture) for scans without usable UVs.
export function boxUV(g) {
  const p = g.attributes.position, n = g.attributes.normal
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i))
    let u, v
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i) }
    else if (ay >= az) { u = p.getX(i); v = p.getZ(i) }
    else { u = p.getX(i); v = p.getY(i) }
    uv[i * 2] = u; uv[i * 2 + 1] = v
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

export function useMergedMesh(url, { projectUV = false } = {}) {
  const { scene } = useGLTF(url)
  return useMemo(() => {
    scene.updateMatrixWorld(true)
    let found = null
    scene.traverse(o => {
      if (o.isMesh && !found) {
        const geometry = toFloat(o.geometry)
        geometry.applyMatrix4(o.matrixWorld)
        if (projectUV && geometry.attributes.normal) boxUV(geometry)
        geometry.computeBoundingBox()
        // a plain matte stone material from the scan's colour and normal maps
        // (scanned specular or gloss data reads as black or chalky in this light)
        const material = new THREE.MeshStandardMaterial({
          map: o.material.map, normalMap: o.material.normalMap, color: '#e4dccf', roughness: 0.92, metalness: 0, envMapIntensity: 0.6,
        })
        found = { geometry, material }
      }
    })
    return found
  }, [scene, projectUV])
}

/** Instanced copies of a single-mesh GLB. items: [{ position, rotationY, scale }] */
export function ModelInstances({ url, items, material, onBottom = true, projectUV = false }) {
  const mesh = useMergedMesh(url, { projectUV })
  const ref = useRef()
  useLayoutEffect(() => {
    if (!ref.current || !mesh) return
    const box = mesh.geometry.boundingBox
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
    items.forEach((it, i) => {
      const k = it.scale ?? 1
      s.setScalar(k)
      q.setFromEuler(new THREE.Euler(0, it.rotationY ?? 0, 0))
      p.set(...it.position)
      if (onBottom) p.y += -box.min.y * k
      m.compose(p, q, s)
      ref.current.setMatrixAt(i, m)
    })
    ref.current.instanceMatrix.needsUpdate = true
    ref.current.computeBoundingSphere()
  }, [mesh, items, onBottom, material])
  if (!mesh) return null
  return <instancedMesh ref={ref} args={[mesh.geometry, material ?? mesh.material, items.length]} frustumCulled={false} />
}

// Which gopuram stands at the gate: 'scan', the photogrammetry of the
// Uthirakosamangai gopuram, exactly as it stands; 'painted', built from code
// to its measure and painted after it (paintedTower.js); or 'chola', built
// from code after the Keralantakan gateway of the great temple at Thanjavur
// (cholaTower.js). The last two are kept whole as backups. Change the default
// here to bring one back for everyone; ?gopuram=painted (or =chola, =scan) in
// the address picks one by hand. (index.html fetches the scan early unless
// the address asks for another.)
const GOPURAMS = ['scan', 'painted', 'chola']
export const GOPURAM_DEFAULT = 'scan'
export const GOPURAM_STYLE = (() => {
  try {
    const asked = new URLSearchParams(window.location.search).get('gopuram')
    return GOPURAMS.includes(asked) ? asked : GOPURAM_DEFAULT
  } catch { return GOPURAM_DEFAULT }
})()
if (GOPURAM_STYLE === 'scan') useGLTF.preload(MODEL.gopuram)

/**
 * Clones of a whole GLB scene (shared geometry and materials).
 * With `height`, the model is first centred on x/z, stood on y = 0 and scaled
 * to that height; each item's `scale` then multiplies it.
 * items: [{ position, rotationY, scale }]
 */
export function Scatter({ url, items, height, tweak }) {
  const { scene } = useGLTF(url)
  // every mesh of the model, baked into model space (fitted to `height`)
  const parts = useMemo(() => {
    const root = new THREE.Group()
    const inner = scene.clone(true)
    if (height) {
      inner.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(inner)
      const k = height / box.getSize(new THREE.Vector3()).y
      const c = box.getCenter(new THREE.Vector3())
      inner.position.set(-c.x * k, -box.min.y * k, -c.z * k)
      inner.scale.multiplyScalar(k)
    }
    root.add(inner)
    tweak?.(root)
    root.updateMatrixWorld(true)
    const out = []
    root.traverse(o => {
      if (o.isMesh) {
        const geometry = toFloat(o.geometry)
        geometry.applyMatrix4(o.matrixWorld)
        out.push({ geometry, material: o.material })
      }
    })
    return out
  }, [scene, height, tweak])
  const matrices = useMemo(() => items.map(it => new THREE.Matrix4().compose(
    new THREE.Vector3(...it.position),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.rotationY ?? 0),
    new THREE.Vector3().setScalar(it.scale ?? 1),
  )), [items])
  return <>{parts.map((p, i) => <InstancedPart key={i} {...p} matrices={matrices} />)}</>
}

function InstancedPart({ geometry, material, matrices }) {
  const ref = useRef()
  useLayoutEffect(() => {
    matrices.forEach((m, i) => ref.current.setMatrixAt(i, m))
    ref.current.instanceMatrix.needsUpdate = true
    ref.current.computeBoundingSphere()
    sunShadow.stale = true // its shadows, at the next frame
  }, [matrices, geometry, material])
  return <instancedMesh ref={ref} args={[geometry, material, matrices.length]} castShadow receiveShadow />
}
