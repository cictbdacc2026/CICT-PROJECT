import { hasWebGL } from './webgl'

// Whether the temple site draws its 3D scene. There is no switch for it: the
// scene needs WebGL, and it is not drawn where it would struggle (2 GB of
// memory or less, two processor cores or fewer, or graphics drawn without a
// graphics chip), nor for the rest of a visit in which it lost its graphics
// memory. There the temple site carries on over its painted sky
// (TempleJourney's flat form); a phone gets the phone site (siteKind.js).
// A loss keeps the scene off for a few minutes of the visit (a device short of
// graphics memory is not made to fail again at once), then it is tried again.
const LOST = 'tirs-scene-lost' // when the scene last lost its graphics memory
const LOST_FOR = 5 * 60e3

// (in a locked-down frame even naming the store throws)
const read = (store, key) => { try { return window[store].getItem(key) } catch { return null } }

try {
  // the header's old 3D switch kept a choice here: it no longer counts
  localStorage.removeItem('tirs-3d')
  // an earlier version marked a loss here, wrongly also whenever the scene was
  // merely taken down: it no longer counts
  sessionStorage.removeItem('tirs-3d-lost')
} catch { /* private mode */ }

// Safari on an iPhone or iPad always says 2 processor cores, whatever the
// chip (WebKit keeps the true number from pages): there the count says nothing.
export function coresHidden() {
  const nav = typeof navigator !== 'undefined' ? navigator : {}
  const ua = nav.userAgent || ''
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)
}

let weak
export function weakDevice() {
  if (weak !== undefined) return weak
  const nav = typeof navigator !== 'undefined' ? navigator : {}
  weak = (nav.deviceMemory || 8) <= 2 || (!coresHidden() && (nav.hardwareConcurrency || 8) <= 2) || drawnInSoftware()
  return weak
}

// Drawn in software, not by a graphics chip: the browser refuses a context
// that asks to fail in that case, or it names a software renderer.
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i
function drawnInSoftware() {
  // index.html may have asked already, before the scripts loaded
  if (typeof window.__tirsSoftGL === 'boolean') return window.__tirsSoftGL
  try {
    const c = document.createElement('canvas')
    const opts = { failIfMajorPerformanceCaveat: true }
    const gl = c.getContext('webgl2', opts) || c.getContext('webgl', opts)
    if (!gl) return true
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return SOFTWARE.test(name)
  } catch {
    return true
  }
}

export function sceneLostThisVisit() {
  const at = Number(read('sessionStorage', LOST))
  return at > 0 && Date.now() - at < LOST_FOR
}

export function wants3D() {
  return hasWebGL() && !sceneLostThisVisit() && !weakDevice()
}

// The scene lost its graphics memory: the page in view carries on without it
// (TempleJourney's flat form), and so do page loads in the next few minutes.
export function sceneLost() {
  try { sessionStorage.setItem(LOST, String(Date.now())) } catch { /* noop */ }
}
