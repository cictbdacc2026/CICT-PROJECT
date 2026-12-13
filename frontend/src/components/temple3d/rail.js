// The journey is one rail, 0 → 5: one unit per chapter. HTML sections map
// scroll to the rail; the camera, light and every scene read from it.
// These are the rail's landmarks, shared by the page (which must load at once,
// without three.js) and the scene (path.js, which re-exports them).
export const CHAPTERS = ['arrival', 'threshold', 'hall', 'guide', 'sanctum']
export const RAIL_END = CHAPTERS.length

// Arrival beats on the rail (shared with the HTML overlay).
export const ARRIVAL = { skyHold: 0.1, revealed: 0.45, splitFrom: 0.42, splitTo: 0.8 }

// The palm-leaf manuscript on its stand, just inside: the camera comes up to it
// and holds from STAND_AT to STAND_END while it opens (STAND_OPEN: the cord
// slips off, the cover swings away, the leaves fan out), then walks on.
export const STAND_AT = 2.3
export const STAND_END = 2.5
export const STAND_OPEN = { cord: [2.2, 2.3], cover: [2.26, 2.35], fan: [2.3, 2.43] }

// The plaque: square on to it from PLAQUE_AT to PLAQUE_END, its text shown over
// PLAQUE_SHOW (in from, full, out from, gone). Then the doors at the far end
// swing open over DOORS_OPEN onto the open courtyard behind the hall, in
// daylight, and across it the old enclosure wall of sandstone, its panels cut
// with inscriptions. The camera walks out (OUT_DOOR: through the doorway) and
// across to the wall (AT_WALL: close before it), up to its middle panel, a
// fresh slab with nothing cut on it yet, which at RAIL_END fills the screen and
// is the workspace page. The page is laid on the slab from WS_FAR (in from,
// whole: as soon as the doors stand open, when the slab is seen whole through
// the doorway) and is inscribed from the top by the time the visitor steps out
// (temple3d.css, --ws-ink), so it is there to see all the way across; it takes
// input once WORKSPACE_OPEN ends. Leaving the workspace goes back to
// BACK_IN_HALL.
export const PLAQUE_AT = 3.42
export const PLAQUE_END = 3.76
export const PLAQUE_SHOW = [3.3, 3.42, 3.76, 3.86]
export const DOORS_OPEN = [4.44, 4.64]
export const OUT_DOOR = 4.78
export const AT_WALL = 4.9
export const WS_FAR = [4.64, 4.71]
export const WORKSPACE_OPEN = [4.84, 4.985]
export const BACK_IN_HALL = 4.38
// On a screen taller than it is wide (path.js: lightMode) the page is not laid
// on the slab: the visitor steps out of the dim hall into the sunlit
// courtyard, and the daylight fills the view as it does the eyes, then clears
// to the page. DAYLIGHT: [brightening from, full, clearing from, clear]; the
// page is there, flat and whole, from `full` (temple3d.css, .tj-daylight).
export const DAYLIGHT = [4.7, 4.83, 4.88, 4.98]

// Progress (0–1) of a range on the rail.
export const span = (rail, from, to) => Math.min(1, Math.max(0, (rail - from) / (to - from)))

// ── Reading the plaque along its length (narrow screens) ──────────────────
// On a screen narrower than PAN_ASPECT the whole plaque cannot be read at
// once: the slab stays as it is, a long horizontal stone, and the visitor
// reads along it as one walks along an inscription, a panel at a time. Its
// words are set in PLAQUE_PANELS panels side by side (the heading, then the
// four rules); the camera stands square on to the slab and steps from panel
// to panel as the visitor scrolls, pausing on each (path.js). That wants more
// scrolling than the rest of the chapter: there the chapter is taller
// (temple3d.css, .tj-pan) and its scroll is shared out unevenly (GUIDE_PAN:
// [fraction of the chapter's scroll, rail]), so the walk up to the slab and
// away from it take about as long as on a wide screen, and the reading the
// rest.
export const PAN_ASPECT = 1.15
export const panMode = (w, h) => w / h < PAN_ASPECT
export const PLAQUE_PANELS = 5
const PAN_HOLD = 1.6 // the pause on a panel, to the glide between two
const PAN_UNIT = 1 / (PLAQUE_PANELS * PAN_HOLD + PLAQUE_PANELS - 1)
const PAN_SEG = PAN_UNIT * (PAN_HOLD + 1) // a pause and the glide after it
export const GUIDE_PAN = [[0, 3], [0.22, PLAQUE_AT], [0.87, PLAQUE_END], [1, 4]]
const along = (pairs, x, i, o) => {
  for (let k = 0; k < pairs.length - 1; k++) {
    const a = pairs[k], b = pairs[k + 1]
    if (x <= b[i] || k === pairs.length - 2) return a[o] + (b[o] - a[o]) * Math.min(1, Math.max(0, (x - a[i]) / (b[i] - a[i])))
  }
  return x
}
// the rail for a fraction of the guide chapter's scroll, and back
export const guideRail = f => along(GUIDE_PAN, f, 0, 1)
export const guideFraction = r => along(GUIDE_PAN, r, 1, 0)

// Which panel is being read (0 … PLAQUE_PANELS - 1; between two while the
// camera glides on), from the rail
export function plaquePan(rail) {
  const p = span(rail, PLAQUE_AT, PLAQUE_END)
  const k = Math.min(PLAQUE_PANELS - 1, Math.floor(p / PAN_SEG))
  const f = (p - k * PAN_SEG) / PAN_UNIT - PAN_HOLD
  return k + (f <= 0 ? 0 : f >= 1 ? 1 : (1 - Math.cos(Math.PI * f)) / 2)
}
// Where to come to rest when the scroll stops part-way through a glide: back
// on the panel it left or on to the next, whichever is nearer, a little way
// into the pause there. Null where the camera is not gliding.
export function plaqueRest(rail) {
  if (rail <= PLAQUE_AT || rail >= PLAQUE_END) return null
  const p = span(rail, PLAQUE_AT, PLAQUE_END)
  const k = Math.min(PLAQUE_PANELS - 1, Math.floor(p / PAN_SEG))
  const f = (p - k * PAN_SEG) / PAN_UNIT - PAN_HOLD
  if (f <= 0 || k >= PLAQUE_PANELS - 1) return null
  const rest = f < 0.5 ? k * PAN_SEG + PAN_UNIT * PAN_HOLD * 0.88 : (k + 1) * PAN_SEG + PAN_UNIT * PAN_HOLD * 0.12
  return PLAQUE_AT + rest * (PLAQUE_END - PLAQUE_AT)
}
