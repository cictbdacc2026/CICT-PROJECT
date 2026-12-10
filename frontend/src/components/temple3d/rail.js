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

// Progress (0–1) of a range on the rail.
export const span = (rail, from, to) => Math.min(1, Math.max(0, (rail - from) / (to - from)))
