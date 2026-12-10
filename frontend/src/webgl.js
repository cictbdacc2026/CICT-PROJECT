// Whether this browser can draw the 3D temple. Checked once; the context made
// to ask is given back at once (a page may hold only a few).
let cached
export function hasWebGL() {
  if (cached !== undefined) return cached
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') || c.getContext('webgl')
    cached = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    cached = false
  }
  return cached
}
