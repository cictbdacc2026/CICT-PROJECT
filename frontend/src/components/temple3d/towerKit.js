import * as THREE from 'three'

/*
 * The kit the code-built gopurams are made with (cholaTower.js,
 * paintedTower.js): a small mesh builder that writes plain triangles into one
 * mesh per material, each vertex carrying its shade (the occlusion of
 * recesses, soffits and the feet of walls) times its paint, and its texture
 * coordinates (a metre of texture per metre of surface, on the plane its
 * normal faces most, as models.jsx's boxUV lays them); the profiles of the
 * turned and vaulted forms; and the parts both towers share.
 *
 * Gopuram3D's frame: the gateway's axis is the z axis, its front looks along
 * +z, the ground is y = 0. Metres.
 */

const WHITE = [1, 1, 1]

/* ── A small mesh builder ─────────────────────────────────────────────── */

// Parts are placed in a frame: x along a face, y up, z out of it. A frame is
// turned in quarter turns about y (0 looks along +z, 1 along +x, 2 along -z,
// 3 along -x). [xx, xz, zx, zz]: world x = xx·x + xz·z, world z = zx·x + zz·z.
const TURN = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]]

export class Frame {
  constructor() { this.q = 0; this.ox = 0; this.oz = 0; this.stack = [] }
  /** Enter a frame turned dq quarter turns from this one, its origin at this one's (x, z). */
  push(dq = 0, x = 0, z = 0) {
    const f = TURN[this.q]
    this.stack.push([this.q, this.ox, this.oz])
    this.ox += f[0] * x + f[1] * z
    this.oz += f[2] * x + f[3] * z
    this.q = (this.q + dq + 4) % 4
  }
  pop() { [this.q, this.ox, this.oz] = this.stack.pop() }
}

function normal3(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
  const l = Math.hypot(x, y, z)
  return l > 1e-10 ? [x / l, y / l, z / l] : null
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export class Mesher {
  constructor(frame) {
    this.fr = frame; this.paint = WHITE
    // (typed arrays, grown as they fill: a tower has some 400 000 vertices)
    this.n = 0; this.cap = 0
    this.min = [Infinity, Infinity, Infinity]; this.max = [-Infinity, -Infinity, -Infinity]
    this.grow(65536)
  }

  grow(need) {
    const cap = Math.max(need, this.cap * 2)
    const more = (a, k) => { const b = new Float32Array(cap * k); if (a) b.set(a); return b }
    this.pos = more(this.pos, 3); this.nor = more(this.nor, 3); this.col = more(this.col, 3); this.uv = more(this.uv, 2)
    this.cap = cap
  }

  /** Paint what follows in colour c (linear [r, g, b]); returns the paint it replaces. */
  setPaint(c) { const was = this.paint; this.paint = c; return was }

  vert(p, n, s) {
    if (this.n === this.cap) this.grow(this.n + 1)
    const { q, ox, oz } = this.fr, f = TURN[q], i = this.n * 3, j = this.n * 2
    const x = ox + f[0] * p[0] + f[1] * p[2], y = p[1], z = oz + f[2] * p[0] + f[3] * p[2]
    const nx = f[0] * n[0] + f[1] * n[2], ny = n[1], nz = f[2] * n[0] + f[3] * n[2]
    const P = this.pos, N = this.nor, C = this.col, U = this.uv, c = this.paint
    P[i] = x; P[i + 1] = y; P[i + 2] = z
    N[i] = nx; N[i + 1] = ny; N[i + 2] = nz
    C[i] = s * c[0]; C[i + 1] = s * c[1]; C[i + 2] = s * c[2]
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz)
    if (ax >= ay && ax >= az) { U[j] = z; U[j + 1] = y } else if (ay >= az) { U[j] = x; U[j + 1] = z } else { U[j] = x; U[j + 1] = y }
    const lo = this.min, hi = this.max
    if (x < lo[0]) lo[0] = x
    if (x > hi[0]) hi[0] = x
    if (y < lo[1]) lo[1] = y
    if (y > hi[1]) hi[1] = y
    if (z < lo[2]) lo[2] = z
    if (z > hi[2]) hi[2] = z
    this.n++
  }

  /** A triangle; flat unless normals are given. */
  tri(a, b, c, sa = 1, sb = sa, sc = sa, na, nb, nc) {
    if (!na) { na = nb = nc = normal3(a, b, c); if (!na) return }
    this.vert(a, na, sa); this.vert(b, nb, sb); this.vert(c, nc, sc)
  }

  /** A flat quad a b c d, anticlockwise seen from its front; shades per corner. */
  quad(a, b, c, d, sa = 1, sb = sa, sc = sb, sd = sa) {
    const n = normal3(a, b, c) || normal3(a, c, d)
    if (!n) return
    this.vert(a, n, sa); this.vert(b, n, sb); this.vert(c, n, sc)
    this.vert(a, n, sa); this.vert(c, n, sc); this.vert(d, n, sd)
  }

  /** A flat quad turned (if need be) to face `dir`: no winding to get wrong. */
  facing(a, b, c, d, dir, s = 1) {
    const n = normal3(a, b, c) || normal3(a, c, d)
    if (!n) return
    if (dot(n, dir) < 0) this.quad(d, c, b, a, s)
    else this.quad(a, b, c, d, s)
  }

  /**
   * An axis-aligned box. s: shade at its foot, top: at its head (a vertical
   * gradient); each face takes a factor, 0 leaving it out. Bottom (down) and
   * back faces are left out unless asked for: most parts stand on something
   * and against a wall.
   */
  box(x0, x1, y0, y1, z0, z1, { s = 1, top = s, front = 1, back = 0, left = 1, right = 1, up = 1, down = 0 } = {}) {
    if (front) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], s * front, s * front, top * front, top * front)
    if (back) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], s * back, s * back, top * back, top * back)
    if (right) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], s * right, s * right, top * right, top * right)
    if (left) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], s * left, s * left, top * left, top * left)
    if (up) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top * up)
    if (down) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], s * down)
  }

  /** A convex outline [[x, y], …] on the plane z1, extruded back to z0. */
  prism(poly, z0, z1, s = 1) {
    const n = poly.length
    let cx = 0, cy = 0
    for (const [x, y] of poly) { cx += x / n; cy += y / n }
    for (let i = 1; i < n - 1; i++) {
      const a = [poly[0][0], poly[0][1], z1], b = [poly[i][0], poly[i][1], z1], c = [poly[i + 1][0], poly[i + 1][1], z1]
      const nn = normal3(a, b, c)
      if (nn && nn[2] < 0) this.tri(a, c, b, s); else this.tri(a, b, c, s)
    }
    for (let i = 0; i < n; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % n]
      this.facing([ax, ay, z1], [ax, ay, z0], [bx, by, z0], [bx, by, z1], [(ax + bx) / 2 - cx, (ay + by) / 2 - cy, 0], s * 0.9)
    }
  }

  /**
   * A moulded ring swept round a rectangle of half size hx × hz (centred on
   * the frame's origin), with mitred corners and flat facets, as carved stone
   * is cut. profile: [[y, projection], …] from the bottom up; a point may
   * carry a paint, for the bands from it up ([y, projection, paint]: the
   * paint is left set). Undersides are shaded darker; the top is closed.
   */
  ring(profile, hx, hz, { back = false } = {}) {
    for (let i = 0; i < profile.length - 1; i++) {
      const [y0, p0] = profile[i], [y1, p1] = profile[i + 1]
      const ax = hx + p0, az = hz + p0, bx = hx + p1, bz = hz + p1
      const s = y0 === y1 && p1 > p0 ? 0.58 : 1
      if (profile[i][2]) this.paint = profile[i][2]
      this.quad([-ax, y0, az], [ax, y0, az], [bx, y1, bz], [-bx, y1, bz], s)
      this.quad([ax, y0, az], [ax, y0, -az], [bx, y1, -bz], [bx, y1, bz], s)
      this.quad([-ax, y0, -az], [-ax, y0, az], [-bx, y1, bz], [-bx, y1, -bz], s)
      if (back) this.quad([ax, y0, -az], [-ax, y0, -az], [-bx, y1, -bz], [bx, y1, -bz], s)
    }
    const [yt, pt] = profile[profile.length - 1]
    const tx = hx + pt, tz = hz + pt
    this.quad([-tx, yt, tz], [tx, yt, tz], [tx, yt, -tz], [-tx, yt, -tz])
  }

  /** A turned form (finial, pot, kalasam): profile [[radius, height], …] from the bottom up. */
  lathe(cx, y0, cz, prof, k = 1, segs = 10, s = 1) {
    const n = prof.length
    const pn = prof.map((_, i) => {
      const a = prof[Math.max(0, i - 1)], b = prof[Math.min(n - 1, i + 1)]
      const dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1
      return [dy / l, -dr / l]
    })
    for (let j = 0; j < segs; j++) {
      const a0 = (j / segs) * Math.PI * 2, a1 = ((j + 1) / segs) * Math.PI * 2
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1)
      for (let i = 0; i < n - 1; i++) {
        const r0 = prof[i][0] * k, h0 = y0 + prof[i][1] * k, r1 = prof[i + 1][0] * k, h1 = y0 + prof[i + 1][1] * k
        const A = [cx + r0 * s0, h0, cz + r0 * c0], B = [cx + r0 * s1, h0, cz + r0 * c1]
        const C = [cx + r1 * s1, h1, cz + r1 * c1], D = [cx + r1 * s0, h1, cz + r1 * c0]
        const p = pn[i], u = pn[i + 1]
        const nA = [p[0] * s0, p[1], p[0] * c0], nB = [p[0] * s1, p[1], p[0] * c1]
        const nC = [u[0] * s1, u[1], u[0] * c1], nD = [u[0] * s0, u[1], u[0] * c0]
        if (r0 > 1e-6) this.tri(A, B, C, s, s, s, nA, nB, nC)
        if (r1 > 1e-6) this.tri(A, C, D, s, s, s, nA, nC, nD)
      }
    }
  }

  /** The square, bell-shaped dome of a kuta: half side `half` at its widest, `h` high. */
  squareDome(cx, y0, cz, half, h, s = 1) {
    const n = DOME.length
    const pn = DOME.map((_, i) => {
      const a = DOME[Math.max(0, i - 1)], b = DOME[Math.min(n - 1, i + 1)]
      const ds = (b[0] - a[0]) * half, dy = (b[1] - a[1]) * h, l = Math.hypot(ds, dy) || 1
      return [dy / l, -ds / l] // (out of the face, up)
    })
    for (let f = 0; f < 4; f++) {
      this.fr.push(f, cx, cz)
      for (let i = 0; i < n - 1; i++) {
        const s0 = DOME[i][0] * half, y_0 = y0 + DOME[i][1] * h, s1 = DOME[i + 1][0] * half, y_1 = y0 + DOME[i + 1][1] * h
        const na = [0, pn[i][1], pn[i][0]], nb = [0, pn[i + 1][1], pn[i + 1][0]]
        const sh = s * (0.9 + 0.1 * DOME[i][1])
        this.tri([-s0, y_0, s0], [s0, y_0, s0], [s1, y_1, s1], sh, sh, sh, na, na, nb)
        if (s1 > 1e-6) this.tri([-s0, y_0, s0], [s1, y_1, s1], [-s1, y_1, s1], sh, sh, sh, na, nb, nb)
      }
      this.fr.pop()
    }
  }

  /**
   * A wagon vault along x (from -L to L) on y0: half width w, height h. Its
   * ends are closed (ends: [at -x, at +x]), each framed by a horseshoe gable
   * (a band `frame`·w wide standing out `d`) with a finial `finial`·h high.
   * Its curved surface and its ends' fill can be left out (surface, fill), to
   * draw the frames in a paint of their own.
   */
  vault(L, y0, w, h, { ends = [1, 1], frame = 0.12, d = 0.08, finial = 0.3, s = 1, eave = 0.85, surface = true, fill = true } = {}) {
    const sec = [] // (z, y) from the front eave over the ridge to the back eave
    for (const [u, v] of VAULT) sec.push([u * w, v * h])
    for (let i = VAULT.length - 2; i >= 0; i--) sec.push([-VAULT[i][0] * w, VAULT[i][1] * h])
    const m = sec.length
    const nrm = sec.map((_, i) => {
      const a = sec[Math.max(0, i - 1)], b = sec[Math.min(m - 1, i + 1)]
      const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1
      return [dy / l, -dz / l] // (z, y)
    })
    const shade = y => s * (eave + (1 - eave) * y / h)
    for (let i = 0; surface && i < m - 1; i++) {
      const [za, ya] = sec[i], [zb, yb] = sec[i + 1]
      const na = [0, nrm[i][1], nrm[i][0]], nb = [0, nrm[i + 1][1], nrm[i + 1][0]]
      const sa = shade(ya), sb = shade(yb)
      this.tri([-L, y0 + ya, za], [L, y0 + ya, za], [L, y0 + yb, zb], sa, sa, sb, na, na, nb)
      this.tri([-L, y0 + ya, za], [L, y0 + yb, zb], [-L, y0 + yb, zb], sa, sb, sb, na, nb, nb)
    }
    for (const side of [-1, 1]) {
      if (!ends[side < 0 ? 0 : 1]) continue
      const x = side * L
      for (let i = 0; fill && i < m - 1; i++) {
        const a = [x, y0, 0], b = [x, y0 + sec[i][1], sec[i][0]], c = [x, y0 + sec[i + 1][1], sec[i + 1][0]]
        const nn = normal3(a, b, c)
        if (nn && nn[0] * side < 0) this.tri(a, c, b, s * 0.92); else this.tri(a, b, c, s * 0.92)
      }
      if (frame > 0) {
        const t = frame * w, x1 = x + side * d
        const out = sec.map(([z, y], i) => [z + t * nrm[i][0], y + t * nrm[i][1]])
        const P = ([z, y], xx) => [xx, y0 + y, z]
        for (let i = 0; i < m - 1; i++) {
          const i0 = sec[i], i1 = sec[i + 1], o0 = out[i], o1 = out[i + 1]
          this.facing(P(i0, x1), P(o0, x1), P(o1, x1), P(i1, x1), [side, 0, 0], s)
          const mid = [0, (nrm[i][1] + nrm[i + 1][1]) / 2, (nrm[i][0] + nrm[i + 1][0]) / 2]
          this.facing(P(o0, x), P(o1, x), P(o1, x1), P(o0, x1), mid, s * 0.86)
          this.facing(P(i0, x), P(i1, x), P(i1, x1), P(i0, x1), [0, -mid[1], -mid[2]], s * 0.7)
        }
        if (finial > 0) {
          // a spade-shaped leaf on the crown of the gable
          const f = finial * h, b = h + t * 0.4, hw = Math.max(0.1 * w, t * 1.3)
          const leaf = [[0, b], [hw, b + 0.38 * f], [hw * 0.45, b + 0.78 * f], [0, b + f], [-hw * 0.45, b + 0.78 * f], [-hw, b + 0.38 * f]]
          this.fr.push(side > 0 ? 1 : 3, x, 0)
          this.prism(leaf.map(([z, y]) => [side > 0 ? -z : z, y0 + y]), -d * 0.6, d * 0.4, s)
          this.fr.pop()
        }
      }
    }
  }

  /**
   * A kudu, the horseshoe-arched dormer: facing +z with its foot at (cx, cy,
   * cz), w wide, h high with its finial, d deep, leaning back by `tilt`.
   */
  kudu(cx, cy, cz, w, h, d, { tilt = 0, s = 1, n = 9 } = {}) {
    // (the arch narrows if need be, to leave its legs and finial room in the height)
    const fin = 0.27 * h, R = Math.min(w / 2, (h - fin) / 1.45), r = R * 0.64, c = h - fin - R, al = 0.42
    const ct = Math.cos(tilt), st = Math.sin(tilt)
    const P = (u, v, q) => [cx + u, cy + v * ct + q * st, cz - v * st + q * ct]
    const out = [[R * Math.cos(al), 0]], inn = [[r * Math.cos(al), 0]]
    for (let k = 0; k <= n; k++) {
      const a = -al + (k / n) * (Math.PI + 2 * al)
      out.push([R * Math.cos(a), c + R * Math.sin(a)])
      inn.push([r * Math.cos(a), c + r * Math.sin(a)])
    }
    out.push([-R * Math.cos(al), 0]); inn.push([-r * Math.cos(al), 0])
    const fwd = [0, st, ct]
    for (let i = 0; i < out.length - 1; i++) {
      const [ou0, ov0] = out[i], [ou1, ov1] = out[i + 1], [iu0, iv0] = inn[i], [iu1, iv1] = inn[i + 1]
      this.facing(P(iu0, iv0, d), P(ou0, ov0, d), P(ou1, ov1, d), P(iu1, iv1, d), fwd, s)
      const mu = (ou0 + ou1) / 2, mv = (ov0 + ov1) / 2 - c
      this.facing(P(ou0, ov0, 0), P(ou1, ov1, 0), P(ou1, ov1, d), P(ou0, ov0, d), [mu, mv * ct, -mv * st], s * 0.86)
      const iu = (iu0 + iu1) / 2, iv = (iv0 + iv1) / 2 - c
      this.facing(P(iu0, iv0, 0), P(iu1, iv1, 0), P(iu1, iv1, d), P(iu0, iv0, d), [-iu, -iv * ct, iv * st], s * 0.66)
    }
    // the finial: a pointed leaf on the crown of the arch
    const b = c + R * 0.84, tp = h, hw = R * 0.3
    const leaf = [[0, b], [hw, b + 0.35 * (tp - b)], [hw * 0.4, b + 0.78 * (tp - b)], [0, tp], [-hw * 0.4, b + 0.78 * (tp - b)], [-hw, b + 0.35 * (tp - b)]]
    const front = leaf.map(([u, v]) => P(u, v, d * 0.85))
    for (let i = 1; i < front.length - 1; i++) {
      const nn = normal3(front[0], front[i], front[i + 1])
      if (nn && dot(nn, fwd) < 0) this.tri(front[0], front[i + 1], front[i], s); else this.tri(front[0], front[i], front[i + 1], s)
    }
    for (let i = 0; i < leaf.length; i++) {
      const [au, av] = leaf[i], [bu, bv] = leaf[(i + 1) % leaf.length]
      const mv = (av + bv) / 2 - (b + tp) / 2
      this.facing(P(au, av, 0), P(bu, bv, 0), P(bu, bv, d * 0.85), P(au, av, d * 0.85), [(au + bu) / 2, mv * ct, -mv * st], s * 0.86)
    }
  }

  /**
   * The mesh as plain arrays (built in a worker, they are handed over as
   * they are): { position, normal, color, uv, sphere: [x, y, z, radius] }.
   * With `from` (a point), its triangles nearest that point first.
   */
  arrays(from) {
    const V = this.n
    let pos = this.pos.subarray(0, V * 3), nor = this.nor.subarray(0, V * 3), col = this.col.subarray(0, V * 3), uv = this.uv.subarray(0, V * 2)
    if (from) {
      // (a counting sort on the distance in centimetres: near enough in order)
      const n = V / 3, key = new Uint32Array(n)
      let max = 0
      for (let t = 0; t < n; t++) {
        const o = t * 9
        const x = (pos[o] + pos[o + 3] + pos[o + 6]) / 3 - from[0]
        const y = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3 - from[1]
        const z = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3 - from[2]
        key[t] = Math.round(Math.sqrt(x * x + y * y + z * z) * 100)
        if (key[t] > max) max = key[t]
      }
      const start = new Uint32Array(max + 2)
      for (let t = 0; t < n; t++) start[key[t] + 1]++
      for (let i = 1; i < start.length; i++) start[i] += start[i - 1]
      const P = new Float32Array(pos.length), N = new Float32Array(pos.length), C = new Float32Array(pos.length), T = new Float32Array(uv.length)
      for (let t = 0; t < n; t++) {
        const o = t * 9, w = start[key[t]]++
        for (let j = 0; j < 9; j++) { P[w * 9 + j] = pos[o + j]; N[w * 9 + j] = nor[o + j]; C[w * 9 + j] = col[o + j] }
        for (let j = 0; j < 6; j++) T[w * 6 + j] = uv[t * 6 + j]
      }
      pos = P; nor = N; col = C; uv = T
    } else {
      pos = pos.slice(); nor = nor.slice(); col = col.slice(); uv = uv.slice()
    }
    // (the sphere round the box of its vertices, kept as they were written)
    const lo = this.min, hi = this.max
    const sphere = V ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2] : [0, 0, 0, 0]
    return { position: pos, normal: nor, color: col, uv, sphere }
  }

  geometry(from) { return toGeometry(this.arrays(from)) }
}

/** A mesh's arrays (Mesher.arrays) as a geometry. */
export function toGeometry({ position, normal, color, uv, sphere }) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  g.setAttribute('color', new THREE.BufferAttribute(color, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3])
  return g
}

/* ── Profiles ──────────────────────────────────────────────────────────── */

// The section of a wagon vault, half of it, from the eave to the ridge, as
// fractions of its half width and height: a tall, slightly bulging arch.
export const VAULT = [[1, 0], [1.035, 0.1], [1.02, 0.24], [0.94, 0.45], [0.79, 0.65], [0.57, 0.82], [0.31, 0.94], [0, 1]]
// A kuta's square dome: [fraction of its half side, fraction of its height].
export const DOME = [[0.88, 0], [1, 0.14], [1.03, 0.32], [0.95, 0.55], [0.76, 0.76], [0.47, 0.91], [0.16, 0.99], [0, 1]]
// Turned finials (stupi), a unit high.
export const STUPI = [[0, 0], [0.3, 0.04], [0.42, 0.24], [0.3, 0.5], [0.12, 0.62], [0.17, 0.7], [0.07, 0.82], [0.05, 0.95], [0, 1]]
// The full pot at the foot of a kumbha-panjara, its rim turned out like leaves.
export const POT = [[0.1, 0], [0.18, 0.04], [0.26, 0.17], [0.27, 0.27], [0.2, 0.38], [0.12, 0.43], [0.13, 0.46], [0.25, 0.5], [0.27, 0.54], [0.12, 0.56], [0, 0.56]]
// The kalasam (a unit is 1.75 high), as the scanned tower's were.
export const KALASAM = [[0, 0], [0.3, 0.05], [0.44, 0.36], [0.27, 0.7], [0.13, 0.8], [0.2, 0.92], [0.09, 1.05], [0.06, 1.55], [0, 1.75]]

/**
 * The entablature (prastara) over a wall, `H` high from y0, as [y, projection]:
 * the beam (uttira), the frieze (valabhi) set back above it, the kapota (a
 * cornice with a flat soffit, a hanging lip and a rolled top) projecting P,
 * and the band (vyala-mala) on which the next terrace stands. It reaches in
 * behind the wall's face to close the soffit over recessed bays.
 */
export function prastara(y0, H, P, beam) {
  const y = f => y0 + f * H
  return [
    [y0, -0.45], [y0, beam], [y(0.22), beam],
    [y(0.22), 0.015], [y(0.4), 0.015],
    [y(0.4), 0.05], [y(0.44), 0.93 * P], [y(0.5), P], [y(0.57), 1.01 * P],
    [y(0.65), 0.93 * P], [y(0.72), 0.76 * P], [y(0.78), 0.5 * P], [y(0.81), 0.2 * P], [y(0.82), 0.05],
    [y0 + H, 0.05], [y0 + H, 0],
  ]
}

/* ── Shared parts ──────────────────────────────────────────────────────── */

// Each takes K: { m (the mesher of the current material), dark, gold, fr (the
// shared frame), det (detail: 2 at the gate, 1 for the distant towers) }.

/** A corbel (potika) under a beam: a bracket with bevelled ends. */
export function corbel(K, x, zf, y0, y1, W, D) {
  const ym = y0 + (y1 - y0) * 0.5
  K.m.prism([[x - W / 2, y1], [x - W / 2, ym], [x - W * 0.2, y0], [x + W * 0.2, y0], [x + W / 2, ym], [x + W / 2, y1]], zf, zf + D, 0.92)
}

/**
 * A pilaster (kudya-stambha) on the wall face z = zf, centred on x, from y0
 * to the beam at y1: its base block, a square shaft with a garland band, and
 * a capital of neck, cushion (kumbha), abacus (phalaka) and corbel (potika).
 */
export function pilaster(K, x, zf, y0, y1, w, { full = true } = {}) {
  const m = K.m, d = w * 0.55
  const base = Math.min(w * 1.5, (y1 - y0) * 0.14)
  const capH = Math.min(w * 3, (y1 - y0) * 0.24)
  const yc = y1 - capH
  m.box(x - w * 0.7, x + w * 0.7, y0, y0 + base, zf, zf + d * 1.35, { s: 0.9, top: 0.95 })
  m.box(x - w / 2, x + w / 2, y0 + base, yc, zf, zf + d, { s: 0.94, top: 1 })
  if (K.det > 1 && full) {
    const yb = y0 + base + (yc - y0 - base) * 0.78
    m.box(x - w * 0.56, x + w * 0.56, yb, yb + capH * 0.09, zf, zf + d * 1.12, { down: 0.6 })
    m.box(x - w * 0.42, x + w * 0.42, yc, yc + capH * 0.16, zf, zf + d * 0.9, { s: 0.85 })
    m.box(x - w * 0.68, x + w * 0.68, yc + capH * 0.16, yc + capH * 0.38, zf, zf + d * 1.45, { down: 0.6 })
    m.box(x - w * 0.46, x + w * 0.46, yc + capH * 0.38, yc + capH * 0.47, zf, zf + d * 1.05, { s: 0.85 })
    m.box(x - w * 0.95, x + w * 0.95, yc + capH * 0.47, yc + capH * 0.6, zf, zf + d * 1.85, { down: 0.6 })
    corbel(K, x, zf, yc + capH * 0.6, y1, w * 2.7, d * 1.85)
  } else {
    m.box(x - w * 0.85, x + w * 0.85, yc + capH * 0.4, y1, zf, zf + d * 1.6, { down: 0.6 })
  }
}

/** A small vaulted pediment (sala-shikhara) standing on the wall face over a niche or window. */
export function pediment(K, x, zf, y, hl, a) {
  const m = K.m
  m.box(x - hl - 0.06, x + hl + 0.06, y, y + 0.12 * a, zf, zf + 0.2 * a, { down: 0.58 })
  m.box(x - hl + 0.04, x + hl - 0.04, y + 0.12 * a, y + 0.2 * a, zf, zf + 0.09 * a, { s: 0.85 })
  K.fr.push(0, x, zf)
  m.vault(hl, y + 0.2 * a, 0.3 * a, 0.62 * a, { frame: 0.16, d: 0.035 * a, finial: 0.32, eave: 0.8 })
  if (K.det > 1) {
    // a small dormer at its middle, its gable a kudu
    const reach = 0.42 * a
    K.fr.push(3, 0, reach / 2)
    m.vault(reach / 2, y + 0.2 * a, 0.17 * a, 0.4 * a, { ends: [0, 1], frame: 0.17, d: 0.03 * a, finial: 0.36 })
    K.fr.pop()
  }
  K.fr.pop()
}

/** The pot-and-nest pilaster (kumbha-panjara) of Chola walls, in a recess. */
export function kumbhaPanjara(K, x, zf, y0, y1) {
  const m = K.m
  const top = y0 + (y1 - y0) * 0.68
  m.lathe(x, y0, zf + 0.12, POT, 0.95, K.det > 1 ? 12 : 8, 0.95)
  m.box(x - 0.07, x + 0.07, y0 + 0.5, top, zf, zf + 0.1, { s: 0.85, top: 0.95 })
  m.box(x - 0.16, x + 0.16, top, top + 0.12, zf, zf + 0.17, { down: 0.6 })
  K.fr.push(3, x, zf + 0.1)
  m.vault(0.12, top + 0.12, 0.2, 0.42, { ends: [0, 1], frame: 0.18, d: 0.03, finial: 0.4 })
  K.fr.pop()
}
