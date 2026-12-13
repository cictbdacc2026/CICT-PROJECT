// How much the 3D scene asks of the device: three tiers, decided once from
// what the browser says about it, its processor cores above all.
//  · high: 8 cores or more (and 8 GB or more, where the browser tells):
//    everything at its best. The screen's full sharpness (drawn finer than
//    the screen on an ordinary one, so edges are smooth), sharper shadows,
//    the sharpest texture filtering, the 4K sky, every tree, petal and
//    sparkle. (The 4K tower is decided apart: Gopuram3D.jsx, wantsSharper.)
//  · medium: 5 to 7 cores: the same scene, a little less sharp. A phone or
//    tablet with a capable graphics chip (RICH, below) gets it too.
//  · low: 4 cores or fewer, 4 GB or less, a touch-first phone or tablet
//    whose chip is not known to be capable, a small window, or data saver
//    on: a lighter scene. Fewer trees, no petals or sparkles, no shadows,
//    fewer pixels.
// What is downloaded is a separate choice (LIGHT_ASSETS): every phone and
// tablet gets the smaller sky and textures, which look the same on its screen
// and take a quarter of the graphics memory, whatever its tier. Not the
// scanned gopuram's photographs, which the camera comes close to (models.jsx).
// Whatever the tier, a device that cannot hold its frame rate steps down
// one notch at a time while it runs, and back up when it can (Stage3D).
// index.html repeats the light-assets test for its early downloads.
const nav = typeof navigator !== 'undefined' ? navigator : {}
const win = typeof window !== 'undefined' ? window : null
const media = q => !!win?.matchMedia?.(q).matches
const small = !!win && Math.min(win.innerWidth, win.innerHeight) < 600
const coarse = media('(pointer: coarse)')
const cores = nav.hardwareConcurrency || 8
const memory = nav.deviceMemory || 8 // only Chromium browsers tell, and never above 8
const saveData = !!nav.connection?.saveData

// (?quality=low|medium|high in the address chooses a tier by hand, to compare them)
const asked = (() => { try { return new URLSearchParams(win?.location.search).get('quality') } catch { return null } })()
const chosen = ['low', 'medium', 'high'].includes(asked) ? asked : null

// The graphics chip's name, as WebGL gives it ('' where it is hidden).
// index.html asks once before the scripts load; a phone only.
function gpuName() {
  if (typeof win?.__tirsGPU === 'string') return win.__tirsGPU
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    if (!gl) return ''
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '') : ''
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  } catch { return '' }
}

// A phone or tablet that draws the full scene smoothly: an iPhone or iPad
// on iOS 17 or later (an A12 chip or newer; Safari names no chip), or an
// Android chip of a flagship from 2020 on: Adreno 650-699 (Snapdragon 865
// and 888), 725 and up in the 7xx (8 Gen 1 to 8 Gen 3, 7+ Gen 2), 825 and up
// (8 Elite); Mali-G77 MC9 and G78 MC10 or larger, G610/G615 MC6 or larger,
// any G7xx, Immortalis; Xclipse 900s. The mid-range chips (Adreno 640 and
// under, 710-722, 810; Mali-G57, G68, G76; Xclipse 500s), an unknown chip,
// under 4 GB, or data saver: no.
// If even the lightest of its steps could not keep up on a visit, it starts
// with the light scene for the next three days (Stage3D, rememberLight).
const LIGHT_KEY = 'tirs-3d-light'
const keptLight = (() => { try { const t = Number(localStorage.getItem(LIGHT_KEY)); return t > 0 && Date.now() - t < 3 * 864e5 } catch { return false } })()
export function rememberLight() { try { localStorage.setItem(LIGHT_KEY, String(Date.now())) } catch { /* private mode */ } }
function capableChip() {
  const ua = nav.userAgent || ''
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)) {
    const v = Number((ua.match(/ OS (\d+)_/) || ua.match(/Version\/(\d+)/) || [])[1] || 0)
    return v >= 17
  }
  const g = gpuName()
  let m
  if ((m = g.match(/Adreno\D*(\d{3})/i))) {
    const n = Number(m[1])
    return (n >= 650 && n < 700) || (n >= 725 && n < 800) || n >= 825
  }
  if (/Immortalis/i.test(g)) return true
  if ((m = g.match(/Xclipse\D*(\d{3})/i))) return Number(m[1]) >= 900
  if ((m = g.match(/Mali-G(\d+)(?:\s*M[CP](\d+))?/i))) {
    const n = Number(m[1]), cores = Number(m[2] || 0)
    return n >= 700 || (n >= 610 && n < 700 && cores >= 6) || (n === 77 && cores >= 9) || (n === 78 && cores >= 10)
  }
  return false
}
export const RICH = !chosen && coarse && memory >= 4 && !saveData && !keptLight && capableChip()

export const TIER = chosen || (RICH ? 'medium'
  : coarse || small || cores <= 4 || memory <= 4 || saveData ? 'low'
    : cores >= 8 && memory >= 8 ? 'high' : 'medium')
// the smaller files: index.html's rule (?quality=low or high chooses by hand)
export const LIGHT_ASSETS = asked === 'low' || (asked !== 'high' && (coarse || small || cores <= 4 || memory <= 4 || saveData))
// data saver on: the smallest downloads of all, the gopuram's included
// (models.jsx; index.html repeats the test)
export const SAVE_DATA = saveData
export const LITE = TIER === 'low'
export const HIGH = TIER === 'high'

// The steps the scene can be drawn at, best first: the pixel ratio, the edge
// of the sun's shadow map in texels (0: no shadows), and how often the shadows
// are redrawn (every frame, or every few). A high-end device starts at the
// sharpest: the screen's own pixel ratio (up to 2), and at least 1.5 on an
// ordinary screen, with the finest shadows. Stepping down takes pixels first,
// then shadow detail, then redraws the shadows less often. They are never
// switched off while the scene runs: that rebuilds every surface's shader,
// a visible pause. (The low tier has none from the start.)
// A phone is light work for all its fine screen (a few hundred thousand of
// the page's pixels): it starts a little sharper than the page and sharpens
// up to its screen's own pixels (at most 2) while it keeps up.
const screen = win?.devicePixelRatio || 1
export const PHONE = small && coarse
// a touch screen (a phone or a tablet), whatever its size
export const TOUCH = coarse
// (one with shadows sharpens only to 1.5: finer is hard to see on a phone's
// screen, and the gate, the costliest view, would make it step back down)
const top = HIGH ? Math.min(2, Math.max(1.5, screen))
  : PHONE ? Math.min(LITE ? 2 : 1.5, Math.max(1.25, screen))
    : LITE ? 1.25 : Math.min(1.5, Math.max(1.25, screen))
const ratios = [...new Set([top, 1.5, 1.25, 1].filter(r => r <= top))]
// A phone or tablet with shadows (RICH, or ?quality=medium on one) draws them
// at 1024 texels (2048 once it has sharpened to 1.5): on its screen they look
// the same as the desktop's 2048, at a quarter of the work. When they change
// (a door swings, the sun moves) they are drawn every other frame: a shadow
// one frame behind is not to be seen.
const touchShadows = coarse && !HIGH
export const QUALITY_STEPS = LITE
  ? ratios.map(ratio => ({ ratio, shadow: 0, every: 1 }))
  : touchShadows
    ? [...ratios.map(ratio => ({ ratio, shadow: ratio >= 1.5 ? 2048 : 1024, every: 2 })),
        { ratio: 1, shadow: 1024, every: 3 }, { ratio: 1, shadow: 512, every: 4 }, { ratio: 1, shadow: 512, every: 6 }]
    : [...ratios.map(ratio => ({ ratio, shadow: HIGH && ratio >= 1.5 ? 4096 : 2048, every: 1 })),
        { ratio: 1, shadow: 1024, every: 1 }, { ratio: 1, shadow: 1024, every: 3 }, { ratio: 1, shadow: 512, every: 6 }]
// Where it starts. What a graphics chip keeps up with is set by the pixels it
// draws each frame, so a very large window (an ultra-wide, 4K or portrait
// monitor) starts less sharp than the tier alone would say: measured on a
// laptop's built-in graphics, 1440×900 at 1.5 ran at 29 frames a second, a
// 3440×1440 window at the same ratio at 17. The scene still sharpens itself
// when the chip has room to spare (Stage3D), and steps down when it has not.
const PIXEL_BUDGET = HIGH ? 3.7e6 : 2.6e6
const area = win ? win.innerWidth * win.innerHeight : 0
const wanted = HIGH ? top : PHONE ? Math.min(1.25, top) : LITE ? 1 : 1.25
const startRatio = ratios.find(r => r <= wanted && area * r * r <= PIXEL_BUDGET) ?? ratios[ratios.length - 1]
export const START_STEP = QUALITY_STEPS.findIndex(s => s.ratio === startRatio)
export const START_RATIO = startRatio

/** Texture filtering at grazing angles (floors, walls): the most the
 *  graphics chip allows on a high-end device (three.js caps it there). */
export const aniso = n => (HIGH ? 16 : n)
