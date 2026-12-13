import { paintedTowerArrays } from './paintedTower'
import { cholaTowerArrays } from './cholaTower'

// Builds a code-built gopuram's meshes off the page's thread (towerGeometry.js
// asks): some hundred thousand triangles, a few hundred milliseconds on a
// phone, while the page goes on loading. The arrays are handed back as they
// are, not copied.
const BUILD = { painted: paintedTowerArrays, chola: cholaTowerArrays }

self.onmessage = ({ data: { id, style, det, door } }) => {
  try {
    const parts = BUILD[style](det, door)
    const transfer = []
    for (const p of Object.values(parts)) transfer.push(p.position.buffer, p.normal.buffer, p.color.buffer, p.uv.buffer)
    self.postMessage({ id, parts }, transfer)
  } catch (e) {
    self.postMessage({ id, error: String(e && e.message || e) })
  }
}
