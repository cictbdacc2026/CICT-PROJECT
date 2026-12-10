import * as THREE from 'three'
import { boxUV } from './models'

/**
 * Sweeps a moulding profile around a rectangular core, with mitred corners and
 * flat facets (as carved stone is cut). profile: [[y, projection], …] from the
 * bottom up; projection is measured out from the core of half-size hw × hd.
 * With `gap`, an opening of that width runs through the front and back faces
 * from height `gapFrom` (which must be one of the profile's heights) upwards.
 */
export function mouldedBlock(profile, hw, hd, { gap = 0, gapFrom = Infinity, cap = true } = {}) {
  const pos = []
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d)
  const g = gap / 2
  for (let i = 0; i < profile.length - 1; i++) {
    const [y0, p0] = profile[i], [y1, p1] = profile[i + 1]
    const x0 = hw + p0, z0 = hd + p0, x1 = hw + p1, z1 = hd + p1
    const open = gap > 0 && y0 >= gapFrom
    for (const s of [1, -1]) {
      // front (s = 1) and back (s = -1) faces, split around the opening
      if (open) {
        quad([-s * x0, y0, s * z0], [-s * g, y0, s * z0], [-s * g, y1, s * z1], [-s * x1, y1, s * z1])
        quad([s * g, y0, s * z0], [s * x0, y0, s * z0], [s * x1, y1, s * z1], [s * g, y1, s * z1])
        // the cut faces either side of the opening
        quad([-g, y0, s * hd], [-g, y0, s * z0], [-g, y1, s * z1], [-g, y1, s * hd])
        quad([g, y0, s * z0], [g, y0, s * hd], [g, y1, s * hd], [g, y1, s * z1])
      } else {
        quad([-s * x0, y0, s * z0], [s * x0, y0, s * z0], [s * x1, y1, s * z1], [-s * x1, y1, s * z1])
      }
      // side faces
      quad([s * x0, y0, s * z0], [s * x0, y0, -s * z0], [s * x1, y1, -s * z1], [s * x1, y1, s * z1])
    }
  }
  if (cap) {
    const [yt, pt] = profile[profile.length - 1]
    const xt = hw + pt, zt = hd + pt
    if (gap > 0 && yt >= gapFrom) {
      quad([-xt, yt, zt], [-g, yt, zt], [-g, yt, -zt], [-xt, yt, -zt])
      quad([g, yt, zt], [xt, yt, zt], [xt, yt, -zt], [g, yt, -zt])
    } else {
      quad([-xt, yt, zt], [xt, yt, zt], [xt, yt, -zt], [-xt, yt, -zt])
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.computeVertexNormals()
  boxUV(geo)
  return geo
}

// Profiles, [height, projection] in metres.

// Gopuram adhishthana: upana, jagati, a faceted (tripatta) kumuda, the recessed
// kantha, kapota and pattika; the top band rises past the scan's cut edge.
export const ADHISHTHANA = [
  [0, 0.62], [0.3, 0.62], [0.3, 0.46], [0.82, 0.46], [0.82, 0.36], [0.9, 0.36],
  [0.97, 0.46], [1.08, 0.52], [1.19, 0.46], [1.27, 0.36], [1.27, 0.1], [1.56, 0.1],
  [1.56, 0.34], [1.63, 0.42], [1.84, 0.42], [1.84, 0.16], [1.92, 0.16], [1.92, 0.5],
  [2.56, 0.5], [2.62, 0.42], [2.62, 0],
]
export const KANTHA = { from: 1.27, to: 1.56, depth: 0.1 }

// A guardian's pedestal: a small adhishthana under a projecting slab.
export const PEDESTAL = [
  [0, 0.18], [0.16, 0.18], [0.16, 0.12], [0.3, 0.12], [0.3, 0.05], [0.34, 0.05],
  [0.39, 0.1], [0.45, 0.12], [0.51, 0.1], [0.56, 0.05], [0.56, 0], [0.88, 0],
  [0.88, 0.07], [0.93, 0.12], [1.05, 0.12], [1.05, 0.06], [1.1, 0.06],
]

// Compound wall: a plain plinth below, a rounded coping above.
export const WALL_BASE = [[0, 0.16], [0.35, 0.16], [0.35, 0.08], [0.45, 0.08], [0.45, 0]]
export const WALL_COPING = [[4.6, 0], [4.6, 0.07], [4.72, 0.07], [4.78, 0.14], [4.9, 0.14], [4.96, 0.1], [5.08, 0.04], [5.12, 0]]
