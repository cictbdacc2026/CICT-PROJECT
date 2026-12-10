// How much the 3D scene asks of the device: three tiers, decided once from
// what the browser says about it, its processor cores above all.
//  · high: 8 cores or more (and 8 GB or more, where the browser tells):
//    everything at its best. The screen's full sharpness (drawn finer than
//    the screen on an ordinary one, so edges are smooth), sharper shadows,
//    the sharpest texture filtering, the 4K sky and tower, every tree, petal
//    and sparkle.
//  · medium: 5 to 7 cores: the same scene, a little less sharp.
//  · low: 4 cores or fewer, 4 GB or less, a touch-first tablet, a small
//    window, or data saver on: a lighter scene. A smaller sky and smaller
//    textures, fewer trees, no petals or sparkles, no shadows, fewer pixels.
// Whatever the tier, a device that cannot hold its frame rate steps down
// one notch at a time while it runs, and back up when it can (Stage3D).
// index.html repeats the low-tier test for its early downloads.
const nav = typeof navigator !== 'undefined' ? navigator : {}
const win = typeof window !== 'undefined' ? window : null
const media = q => !!win?.matchMedia?.(q).matches
const small = !!win && Math.min(win.innerWidth, win.innerHeight) < 600
const cores = nav.hardwareConcurrency || 8
const memory = nav.deviceMemory || 8 // only Chromium browsers tell, and never above 8

// (?quality=low|medium|high in the address chooses a tier by hand, to compare them)
const asked = (() => { try { return new URLSearchParams(win?.location.search).get('quality') } catch { return null } })()
export const TIER = ['low', 'medium', 'high'].includes(asked) ? asked
  : media('(pointer: coarse)') || small || cores <= 4 || memory <= 4 || !!nav.connection?.saveData ? 'low'
    : cores >= 8 && memory >= 8 ? 'high' : 'medium'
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
const screen = win?.devicePixelRatio || 1
const top = HIGH ? Math.min(2, Math.max(1.5, screen)) : LITE ? 1.25 : Math.min(1.5, Math.max(1.25, screen))
const ratios = [...new Set([top, 1.5, 1.25, 1].filter(r => r <= top))]
export const QUALITY_STEPS = LITE
  ? ratios.map(ratio => ({ ratio, shadow: 0, every: 1 }))
  : [...ratios.map(ratio => ({ ratio, shadow: HIGH && ratio >= 1.5 ? 4096 : 2048, every: 1 })),
      { ratio: 1, shadow: 1024, every: 1 }, { ratio: 1, shadow: 1024, every: 3 }, { ratio: 1, shadow: 512, every: 6 }]
const startRatio = HIGH ? top : LITE ? 1 : 1.25
export const START_STEP = QUALITY_STEPS.findIndex(s => s.ratio === startRatio)
export const START_RATIO = startRatio

/** Texture filtering at grazing angles (floors, walls): the most the
 *  graphics chip allows on a high-end device (three.js caps it there). */
export const aniso = n => (HIGH ? 16 : n)
