import { toGeometry } from './towerKit'

// The code-built gopurams' geometry (paintedTower.js, cholaTower.js), built in
// a worker (towerWorker.js) so that the page never stops while it is made.
// useTowerGeometry suspends until it is ready, as the scene's textures do, so
// the tower is there in the first frame drawn. Where a worker cannot be had,
// the tower is built on the page's own thread instead. Each tower is built
// once and shared; the worker is let go of when it has nothing left to do.

let worker = null
let pending = 0
let seq = 0
const jobs = new Map()

function release() {
  if (pending || !worker) return
  worker.terminate()
  worker = null
}

function fail(error) {
  for (const job of jobs.values()) job.reject(error)
  jobs.clear()
  pending = 0
  if (worker) worker.terminate()
  worker = null
}

function inWorker(style, det, door) {
  if (!worker) {
    worker = new Worker(new URL('./towerWorker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id)
      if (!job) return
      jobs.delete(data.id)
      pending--
      if (data.error) job.reject(new Error(data.error))
      else job.resolve(data.parts)
      // (let go of it once the towers asked for together are all built)
      setTimeout(release, 1000)
    }
    worker.onerror = e => { e.preventDefault?.(); fail(new Error('tower worker failed')) }
  }
  const id = ++seq
  pending++
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject })
    worker.postMessage({ id, style, det, door: { halfW: door.halfW, top: door.top } })
  })
}

async function onThisThread(style, det, door) {
  if (style === 'chola') return (await import('./cholaTower')).cholaTowerArrays(det, door)
  return (await import('./paintedTower')).paintedTowerArrays(det, door)
}

const built = new Map()

/**
 * The geometries of a code-built tower, one per material ({ stucco, stone,
 * dark, gold }): style 'painted' or 'chola', det 2 (the gate) or 1 (the
 * distant towers), door { halfW, top } (the passage cut through it).
 * Suspends until they are ready.
 */
export function useTowerGeometry(style, det, door) {
  const key = `${style}:${det}:${door.halfW}:${door.top}`
  let entry = built.get(key)
  if (!entry) {
    entry = {}
    let made
    try { made = inWorker(style, det, door) } catch { made = Promise.reject() }
    entry.promise = made
      .catch(() => onThisThread(style, det, door))
      .then(parts => { entry.value = Object.fromEntries(Object.entries(parts).map(([k, a]) => [k, toGeometry(a)])) })
      .catch(error => { entry.error = error })
    built.set(key, entry)
  }
  if (entry.error) throw entry.error
  if (!entry.value) throw entry.promise
  return entry.value
}
