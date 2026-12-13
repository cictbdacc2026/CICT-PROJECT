import { Component, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reportError } from '../../shell/reportError'
import Lenis from 'lenis'
import { useLang } from '../../i18n'
import { SITE } from '../../site'
import { CHAPTERS, RAIL_END, WORKSPACE_OPEN, WS_FAR, PLAQUE_SHOW, DOORS_OPEN, BACK_IN_HALL, panMode, guideRail, guideFraction, plaqueRest } from './rail'
import SkyGate from './SkyGate'
import Plaque from './Plaque'
import Workspace from '../../reading/Workspace'
import SavedReadings from '../../reading/SavedReadings'
import SiteInfo from '../SiteInfo'
import { useInscriptionReading } from '../../reading/useInscriptionReading'
import { sceneLost, wants3D } from '../../scene'
import '../../theme/temple3d.css'

// three.js and the scene come in their own chunk, after the page is up
const Stage3D = lazy(() => import('./Stage3D'))

// If the scene cannot run (a lost GPU, a failed download), the page carries on
// over its painted sky, and the workspace is shown as a plain page at the end.
class SceneBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) {
    console.warn('The 3D scene is unavailable:', error)
    reportError('webgl', error)
    this.props.onFail?.()
  }
  render() { return this.state.failed ? null : this.props.children }
}

// The home page: one persistent 3D canvas behind native HTML sections. Each
// section owns one unit of the rail; the scene reads the rail every frame, and
// the HTML overlay reads it through the --tj-r custom property.
// The visitor signs in at the sky and scrolls down through the gate, past a
// palm-leaf manuscript that opens on its stand, to a plaque that says how to
// get a good reading. The camera then walks on to the doors at the far end;
// they open onto the sunlit courtyard behind the hall, and across it the old
// enclosure wall, its panels cut with inscriptions. The visitor walks out to
// its blank middle slab; the workspace is inscribed on to it and, square on
// to it, the slab is the page. Scrolling up from its top steps back out.
// There is no loading screen: the page works at once over a painted sky, and
// the scene fades in behind it when it is ready.

const LABELS = {
  arrival: ['Welcome', 'வணக்கம்'],
  threshold: ['Photo', 'படம்'],
  hall: ['Read', 'படித்தல்'],
  guide: ['Before you read', 'படிக்கும் முன்'],
  sanctum: ['Workspace', 'பணியிடம்'],
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq) return
    const on = () => setReduced(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduced
}

// Splits the title into two lines; in each line the first half of the words
// flies left and the rest flies right when the gopuram comes into view.
// The lines never wrap, so the widest one is measured (in em, which holds
// through the size transition) and the font size is capped to fit the screen:
// Tamil words run much wider than English ones.
function SplitTitle({ text, id }) {
  const words = text.split(' ')
  const mid = Math.ceil(words.length / 2)
  const lines = [words.slice(0, mid), words.slice(mid)].filter(l => l.length)
  const h1 = useRef(null)
  useLayoutEffect(() => {
    const el = h1.current
    if (!el) return
    const fit = () => {
      const px = parseFloat(getComputedStyle(el).fontSize)
      if (!px) return
      let widest = 0
      for (const line of el.querySelectorAll('.tj-title-line')) {
        const ws = line.querySelectorAll('.tj-word')
        let w = 0
        ws.forEach(s => { w += s.offsetWidth })
        widest = Math.max(widest, w / px + ws.length * 0.24) // 0.12em margin each side
      }
      const room = Math.min(document.documentElement.clientWidth - 32, 72 * 16)
      if (widest > 0) el.style.setProperty('--title-max', `${(room / widest).toFixed(1)}px`)
    }
    fit()
    document.fonts?.ready.then(fit)
    document.fonts?.addEventListener?.('loadingdone', fit) // the Tamil face arrives after first paint
    window.addEventListener('resize', fit)
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', fit)
      window.removeEventListener('resize', fit)
    }
  }, [text])
  return (
    <h1 ref={h1} id={id} className="tj-title" aria-label={text}>
      {lines.map((line, li) => (
        <span key={li} className="tj-title-line" aria-hidden="true">
          {line.map((w, wi) => (
            <span key={wi} className={`tj-word ${wi < line.length / 2 ? 'tj-word--l' : 'tj-word--r'}`}>{w}</span>
          ))}
        </span>
      ))}
    </h1>
  )
}

const GUIDE = CHAPTERS.indexOf('guide')

// A reader who has once walked through to the workspace (signed in, not an
// administrator) opens there from then on, straight away: the 3D scene is not
// even loaded (index.html skips its files too) until they choose to walk
// through the temple again. ?walk in the address shows the walk all the same.
const WALKED = 'tirs-walked'
const hasWalked = () => { try { return localStorage.getItem(WALKED) === '1' } catch { return false } }
const markWalked = () => { try { localStorage.setItem(WALKED, '1') } catch { /* private mode */ } }
const askedForWalk = () => typeof location !== 'undefined' && /[?&]walk(=|&|$)/.test(location.search)
export const returningReader = session => !!session?.user && session.user.role !== 'admin' && hasWalked() && !askedForWalk()

export default function TempleJourney({ session, onSignedIn }) {
  const { t, lang } = useLang()
  const reduced = usePrefersReducedMotion()
  const sections = useRef([])
  const rail = useRef({ target: 0, smooth: 0 }).current
  const pointer = useRef({ x: 0, y: 0 }).current
  const lenis = useRef(null)
  const root = useRef(null)
  const [active, setActive] = useState(0)
  const [inView, setInView] = useState(true)
  const [outside, setOutside] = useState(false) // through the doors, out in the courtyard
  const [wsShown, setWsShown] = useState(false) // the workspace is fading in
  const [wsOpen, setWsOpen] = useState(false)   // …and fully open, at the end of the scroll
  const [plaqueLive, setPlaqueLive] = useState(false) // the plaque's text is readable
  // page elements tied to places in the scene (World.jsx moves them every frame)
  const anchors = useRef({ plaque: null, door: null }).current
  // the camera has settled at the end: while the workspace covers it, the scene
  // need not be drawn (its last frame stays behind the workspace)
  const [atEnd, setAtEnd] = useState(false)
  const [ready, setReady] = useState(false) // the scene has drawn its first frame
  const onReady = useCallback(() => setReady(true), [])
  // The scene failed, or the graphics chip took its memory back: the walk goes
  // on without 3D, over the painted sky, from where the visitor is (the page
  // follows the scroll itself again). A loss also keeps the rest of the visit
  // in the lighter form (scene.js).
  const [flat, setFlat] = useState(() => {
    // no WebGL, a computer that would struggle, or the graphics memory was
    // lost earlier in this visit: start without 3D
    if (wants3D()) return false
    anchors.off = true
    return true
  })
  const onSceneFail = useCallback(() => {
    anchors.off = true // a frame drawn while the scene is taken down must not move the page
    setFlat(true); setReady(false)
  }, [anchors])
  const onSceneLost = useCallback(() => { sceneLost(); onSceneFail() }, [onSceneFail])
  useEffect(() => {
    if (!flat) return
    // the scene laid the plaque on its slab: take that off, so CSS sets it out
    const p = anchors.plaque
    if (p) {
      for (const k of ['width', 'height', 'transform', 'visibility', '--plq-pan']) p.style.removeProperty(k)
      delete p.dataset.painted
      delete p.dataset.pan
    }
    // (nor is the page in the daylight then)
    if (anchors.door) delete anchors.door.dataset.light
  }, [flat, anchors])
  // On a narrow screen the plaque is read along its length, a panel at a time
  // (rail.js: panMode): its chapter is then taller (.tj-pan) and its scroll
  // shared out unevenly (guideRail). Without the scene there is no slab to
  // read along, and the chapter is as on a wide screen.
  const panRef = useRef(false)
  useLayoutEffect(() => {
    const html = document.documentElement
    const read = () => {
      panRef.current = !flat && panMode(window.innerWidth, window.innerHeight)
      html.classList.toggle('tj-pan', panRef.current)
    }
    read()
    window.addEventListener('resize', read)
    return () => { window.removeEventListener('resize', read); html.classList.remove('tj-pan') }
  }, [flat])
  const lockedRef = useRef(!session)
  lockedRef.current = !session
  // a returning reader: at the workspace, without the walk or the scene (above)
  const [quick, setQuick] = useState(() => returningReader(session))

  // Smooth scrolling (skipped for reduced motion).
  useEffect(() => {
    if (reduced) return
    const l = new Lenis({ lerp: 0.1, smoothWheel: true })
    lenis.current = l
    if (lockedRef.current) l.stop()
    let id = requestAnimationFrame(function loop(time) { l.raf(time); id = requestAnimationFrame(loop) })
    return () => { cancelAnimationFrame(id); l.destroy(); lenis.current = null }
  }, [reduced])

  // ── The gate in the sky ────────────────────────────────────────────────
  // Until the visitor signs in the page cannot scroll: the camera holds on the
  // sky. Signing in lifts the mist, unlocks scrolling and glides the camera down
  // to the gopuram, so the descent continues the gesture instead of a page change.
  const locked = !session
  const [gateLeaving, setGateLeaving] = useState(false)
  const [gateShown, setGateShown] = useState(locked)
  useEffect(() => {
    const html = document.documentElement
    if (locked) {
      window.scrollTo(0, 0)
      lenis.current?.stop()
      html.classList.add('tj-locked')
      setGateShown(true)
      setGateLeaving(false)
    } else {
      html.classList.remove('tj-locked')
      lenis.current?.start()
    }
    return () => html.classList.remove('tj-locked')
  }, [locked])

  const gliding = useRef(false)
  const glideTo = (y, duration, onComplete) => {
    if (lenis.current && !reduced) {
      gliding.current = true
      const done = () => { gliding.current = false; onComplete?.() }
      lenis.current.scrollTo(y, { duration, easing: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), onComplete: done })
    } else {
      window.scrollTo(0, typeof y === 'number' ? y : 0)
      onComplete?.()
    }
  }

  // Signing in lifts the mist and frees the scroll; the camera stays in the
  // sky until the visitor scrolls. (Administrators go to their workstation.)
  const handleSignedIn = s => {
    setGateLeaving(true)
    onSignedIn?.(s)
    if (s?.user?.role === 'admin') return
    setTimeout(() => {
      setGateShown(false)
      // a reader who has walked through before goes on to the workspace
      if (returningReader(s)) setQuick(true)
    }, 950)
  }

  // ── The workspace, out of the stone ────────────────────────────────────
  const reading = useInscriptionReading()
  const workspaceY = () => {
    const last = sections.current[CHAPTERS.length - 1]
    return last ? last.offsetTop + last.offsetHeight - window.innerHeight : document.body.scrollHeight
  }
  const goToWorkspace = then => {
    const end = workspaceY()
    const remaining = Math.abs(end - window.scrollY)
    if (remaining < 40) then?.()
    // the walk out across the courtyard to the wall wants a few seconds
    else glideTo(end, Math.min(5.5, 1.7 + remaining / 1800), then)
  }
  // a returning reader opens at the workspace, the page already at its end
  useLayoutEffect(() => {
    if (!quick) return
    rail.target = rail.smooth = RAIL_END
    // held there for a moment (the fonts setting the chapters' height, the
    // browser restoring a scroll position) until the reader moves it themselves
    let theirs = false
    const mine = () => { theirs = true }
    const go = () => {
      if (theirs) return
      const y = workspaceY()
      if (Math.abs(window.scrollY - y) < 2) return
      if (lenis.current) lenis.current.scrollTo(y, { immediate: true, force: true })
      else window.scrollTo(0, y)
    }
    go()
    const frame = requestAnimationFrame(go)
    const later = [0, 250, 800].map(ms => setTimeout(go, ms))
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    events.forEach(e => window.addEventListener(e, mine, { passive: true, capture: true }))
    return () => {
      cancelAnimationFrame(frame)
      later.forEach(clearTimeout)
      events.forEach(e => window.removeEventListener(e, mine, { capture: true }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick])
  // …and walking through the temple again starts at the gate, with the scene
  const walkAgain = () => {
    setQuick(false)
    anchors.off = flat
    rail.target = rail.smooth = 0
    if (lenis.current) lenis.current.scrollTo(0, { immediate: true, force: true })
    else window.scrollTo(0, 0)
  }
  // back out through the doors into the hall (they close behind)
  const backToHall = () => {
    const last = sections.current[CHAPTERS.length - 1]
    if (!last) return
    const y = last.offsetTop + (last.offsetHeight - window.innerHeight) * (BACK_IN_HALL - (CHAPTERS.length - 1))
    glideTo(y, 2.2)
  }
  // Leaving the workspace takes intent. Scrolling up through the page and
  // reaching its top does nothing: the visitor has to go on scrolling up (or
  // pull down well past the top on a touch screen and let go) before the
  // doors are walked back through. A pause resets the count; scrolling down
  // cancels it. The "Back" button leaves at once.
  const wsScroll = useRef(null)
  useEffect(() => {
    const el = wsScroll.current
    if (!el || !wsOpen) return
    const WHEEL_NEED = 900 // px of upward wheel from the top
    const SETTLE = 450     // ms at the top before it counts (momentum from the page)
    let pull = 0, topSince = el.scrollTop <= 0 ? performance.now() : null
    let startY = null, drain = 0
    const reset = () => { pull = 0; startY = null; clearTimeout(drain) }
    const atTop = () => el.scrollTop <= 0 && !el.dataset.locked // not while a dialog is open
    const settled = () => topSince !== null && performance.now() - topSince > SETTLE
    const leave = () => { reset(); backToHall() }
    const onScroll = () => {
      if (el.scrollTop > 0) { topSince = null; if (pull) reset() } else if (topSince === null) topSince = performance.now()
    }
    const wheel = e => {
      if (e.deltaY > 0 || !atTop()) { if (pull) reset(); return }
      if (!settled()) return
      const dy = -e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? innerHeight : 1)
      pull += dy
      clearTimeout(drain)
      drain = setTimeout(reset, 1100)
      if (pull >= WHEEL_NEED) leave()
    }
    const need = () => Math.max(180, innerHeight * 0.3)
    const touchStart = e => { startY = atTop() && settled() && e.touches.length === 1 ? e.touches[0].clientY : null }
    const touchMove = e => {
      if (startY === null) return
      const d = e.touches[0].clientY - startY
      if (d < 0 || !atTop()) reset()
    }
    const touchEnd = e => {
      if (startY === null) return
      const d = (e.changedTouches[0]?.clientY ?? startY) - startY
      if (d >= need()) leave(); else reset()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('wheel', wheel, { passive: true })
    el.addEventListener('touchstart', touchStart, { passive: true })
    el.addEventListener('touchmove', touchMove, { passive: true })
    el.addEventListener('touchend', touchEnd, { passive: true })
    el.addEventListener('touchcancel', reset, { passive: true })
    return () => {
      reset()
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('touchstart', touchStart)
      el.removeEventListener('touchmove', touchMove)
      el.removeEventListener('touchend', touchEnd)
      el.removeEventListener('touchcancel', reset)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsOpen])
  // Leaving the workspace clears it: coming back finds it fresh, with no
  // photo, no marks and no reading. A reading still running is kept: it runs
  // on the server and is there, finished or nearly, on coming back.
  const [wsKey, setWsKey] = useState(0)
  const readingRef = useRef(reading)
  readingRef.current = reading
  const wasShown = useRef(false)
  useEffect(() => {
    if (wasShown.current && !wsShown && !readingRef.current.busy) {
      readingRef.current.clear()
      setWsKey(k => k + 1)
      if (wsScroll.current) wsScroll.current.scrollTop = 0
    }
    wasShown.current = wsShown
  }, [wsShown])
  // out in the daylight, and over the workspace, the site header turns to the
  // page's light bar
  useEffect(() => {
    const html = document.documentElement
    html.classList.toggle('tj-ws-open', outside || wsShown)
    return () => html.classList.remove('tj-ws-open')
  }, [outside, wsShown])
  // the header's links ask for the sky or the stone
  const goRef = useRef(null)
  goRef.current = where => {
    if (locked) return
    if (where === 'workspace') goToWorkspace()
    else if (quick) walkAgain()
    else glideTo(0, Math.min(5, 1.4 + window.scrollY / 2600))
  }
  // once at the workspace, the next visit opens there
  useEffect(() => { if (wsOpen && session?.user && session.user.role !== 'admin') markWalked() }, [wsOpen, session])
  useEffect(() => {
    const on = e => goRef.current?.(e.detail)
    window.addEventListener('tj:go', on)
    return () => window.removeEventListener('tj:go', on)
  }, [])

  // Through the doors: once they have begun to open, stopping on the way down
  // completes the walk into the workspace, never half-way through the doorway.
  // Scrolling back up is left alone. Reading along the plaque, stopping while
  // the camera glides between two panels lets it come to rest on the nearer
  // (not while a finger is still on the screen).
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced
  useEffect(() => {
    let timer = 0, lastY = window.scrollY, dir = 0, touching = false
    const settle = () => {
      if (lockedRef.current || gliding.current) return
      const r = rail.target
      if (dir > 0 && r > DOORS_OPEN[0] + 0.06 && r < WORKSPACE_OPEN[1] - 0.01) { goRef.current?.('workspace'); return }
      const rest = panRef.current && !reducedRef.current && !touching ? plaqueRest(r) : null
      const guide = sections.current[GUIDE]
      if (rest !== null && guide) glideTo(guide.offsetTop + guideFraction(rest) * guide.offsetHeight, 0.55)
    }
    const on = () => {
      const y = window.scrollY
      if (y !== lastY) dir = y > lastY ? 1 : -1
      lastY = y
      clearTimeout(timer)
      timer = setTimeout(settle, 240)
    }
    const down = () => { touching = true; clearTimeout(timer) }
    const up = () => { touching = false; clearTimeout(timer); timer = setTimeout(settle, 240) }
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('touchstart', down, { passive: true })
    window.addEventListener('touchend', up, { passive: true })
    window.addEventListener('touchcancel', up, { passive: true })
    return () => {
      clearTimeout(timer)
      window.removeEventListener('scroll', on)
      window.removeEventListener('touchstart', down)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', up)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rail])

  // Scroll → rail.
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const vh = window.innerHeight
      let r = 0
      sections.current.forEach((el, i) => {
        if (!el) return
        const rect = el.getBoundingClientRect()
        if (rect.top <= 0) {
          const h = i === CHAPTERS.length - 1 ? Math.max(1, rect.height - vh) : rect.height
          const f = Math.min(1, -rect.top / h)
          r = i === GUIDE && panRef.current ? guideRail(f) : i + f
        }
      })
      r = Math.min(RAIL_END, r)
      // the scroll position itself (not smoothed): cards that are carried off
      // when their sticky section ends fade out by it, in step with the page
      document.documentElement.style.setProperty('--tj-s', r.toFixed(4))
      const box = root.current?.getBoundingClientRect()
      setInView(!!box && box.top < vh * 0.5 && box.bottom > vh * 0.5)
      rail.target = r
      setActive(Math.min(CHAPTERS.length - 1, Math.floor(r)))
      setOutside(r > DOORS_OPEN[1] + 0.02)
      setWsShown(r > WS_FAR[0] - 0.01)
      setWsOpen(r >= WORKSPACE_OPEN[1] - 0.01)
      setPlaqueLive(r > PLAQUE_SHOW[1] - 0.05 && r < PLAQUE_SHOW[2] + 0.05)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      document.documentElement.style.removeProperty('--tj-s')
    }
  }, [rail])

  // The smoothed rail drives the HTML overlay (title split, header, workspace) via
  // CSS; until the scene renders, the overlay follows the scroll position itself.
  const readyRef = useRef(false)
  readyRef.current = ready
  useEffect(() => {
    const html = document.documentElement, style = html.style
    let last = -1, lastEnd = false, lastIn = null, id
    const tick = () => {
      const r = reduced || !readyRef.current ? rail.target : rail.smooth
      if (Math.abs(r - last) > 0.0005) {
        style.setProperty('--tj-r', r.toFixed(4))
        last = r
      }
      // past the title the header's Tamil line has faded out: from there it
      // takes no room either (one change, not one per frame)
      const inside = r >= 0.6
      if (inside !== lastIn) { lastIn = inside; html.classList.toggle('tj-inside', inside) }
      const end = r >= RAIL_END - 0.004
      if (end !== lastEnd) { lastEnd = end; setAtEnd(end) }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(id); style.removeProperty('--tj-r'); html.classList.remove('tj-inside') }
  }, [rail, reduced])

  const scrollTo = target => {
    if (lenis.current) lenis.current.scrollTo(target, { duration: 1.6 })
    else (typeof target === 'string' ? document.querySelector(target) : target)?.scrollIntoView()
  }

  const sectionProps = i => ({
    ref: el => { sections.current[i] = el },
    id: `chapter-${CHAPTERS[i]}`,
    className: `tj-chapter tj-chapter--${CHAPTERS[i]}`,
    'aria-labelledby': `tj-${CHAPTERS[i]}-title`,
  })

  return (
    <div className={`tj${flat ? ' is-flat' : ''}`} ref={root}>
      <div className={`tj-stage${ready ? ' is-ready' : ''}`}>
        {!flat && !quick && (
          <SceneBoundary onFail={onSceneFail}>
            <Suspense fallback={null}>
              <Stage3D rail={rail} reduced={reduced} pointer={pointer} anchors={anchors} lang={lang} paused={wsOpen && atEnd} onReady={onReady} onLost={onSceneLost} />
            </Suspense>
          </SceneBoundary>
        )}
      </div>

      {inView && !locked && !outside && !wsShown && !plaqueLive && <nav className="tj-rail" aria-label={t('Introduction chapters', 'அறிமுகப் பகுதிகள்')}>
        <ol>
          {CHAPTERS.map((c, i) => (
            <li key={c}>
              <button type="button" aria-current={active === i ? 'step' : undefined} onClick={() => scrollTo(sections.current[i])}>
                <span className="tj-rail-dot" aria-hidden="true" />
                <span className="tj-rail-label">{t(...LABELS[c])}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>}

      <section {...sectionProps(0)}>
        {/* With the gate up, smooth scrolling is stopped and would swallow every
            swipe; data-lenis-prevent lets a short screen (a phone held sideways)
            scroll the sign-in pane itself to reach Enter. */}
        <div className={`tj-sticky tj-sticky--hero${gateShown ? ' has-gate' : ''}`} data-lenis-prevent={gateShown ? '' : undefined}>
          <div className="tj-hero">
            <p className="tj-kicker" lang={lang === 'ta' ? 'en' : 'ta'}>{lang === 'ta' ? SITE.portal.en : SITE.portal.ta}</p>
            <SplitTitle key={lang} id="tj-arrival-title" text={t(SITE.portal.en, SITE.portal.ta)} />
          </div>
          {gateShown && <SkyGate onSignedIn={handleSignedIn} leaving={gateLeaving} />}
          <div className={`tj-tagline${gateShown ? ' is-waiting' : ''}`}>
            <p className="tj-lede">
              {t('read a Tamil inscription from a single photo',
                'ஒரே படத்திலிருந்து தமிழ்க் கல்வெட்டைப் படியுங்கள்')}
            </p>
            <p className="tj-meta">{t('Photo · Read · Tamil and English', 'படம் · படித்தல் · தமிழ், ஆங்கிலம்')}</p>
            <p className="tj-scroll">{t('Scroll down to your workspace', 'கீழே ஸ்க்ரோல் செய்து பணியிடத்துக்குச் செல்லுங்கள்')}</p>
          </div>
          <div className={`tj-skips${gateShown ? ' is-waiting' : ''}`}>
            <button type="button" className="tj-link" onClick={() => goToWorkspace()}>
              {t('Go straight to the workspace', 'நேராகப் பணியிடத்துக்குச் செல்லுங்கள்')}
            </button>
          </div>
        </div>
      </section>

      <section {...sectionProps(1)}>
        <div className="tj-sticky">
          <div className="tj-card tj-card--photo">
            <p className="tj-label"><span className="tj-step">01</span>{t('Photo', 'படம்')}</p>
            <h2 id="tj-threshold-title">{t('One clear photo is enough', 'தெளிவான ஒரு படம் போதும்')}</h2>
            <p>{t('A stone inscription, a paper copy (estampage) or a palm-leaf scan. Take it straight on, in even or soft side light, with the letters sharp.',
              'கல்வெட்டு, காகிதப் படி, ஓலைச்சுவடி ஸ்கேன் என எதுவாகவும் இருக்கலாம். எழுத்துகள் தெளிவாகத் தெரியும்படி, சீரான அல்லது மென்மையான பக்க வெளிச்சத்தில், நேராகப் படம் எடுங்கள்.')}</p>
            <p className="tj-note">{t('JPEG, PNG or WebP. One inscription per photo works best.', 'JPEG, PNG அல்லது WebP. ஒரு படத்தில் ஒரு கல்வெட்டு இருந்தால் நல்லது.')}</p>
          </div>
        </div>
      </section>

      <section {...sectionProps(2)}>
        {/* The palm-leaf manuscript opens on its stand in the scene, on the
            left (above, on a tall screen); the card stands beside it. */}
        <div className="tj-sticky tj-sticky--stand">
          <div className="tj-card tj-card--stand">
            <p className="tj-label"><span className="tj-step">02</span>{t('Read', 'படித்தல்')}</p>
            <h2 id="tj-hall-title">{t('Choose the lines, then read', 'வரிகளைத் தேர்வு செய்து படியுங்கள்')}</h2>
            <p className="tj-card-lede">{t('In the workspace you choose what to read: the lines you want, an area you mark, or the whole photo. Nothing is read until you press Start.',
              'பணியிடத்தில் எதைப் படிக்க வேண்டும் என்று நீங்களே தேர்வு செய்யலாம்: வேண்டிய வரிகள், நீங்கள் குறிக்கும் பகுதி, அல்லது முழுப் படம். "படிக்கத் தொடங்கு" அழுத்தும் வரை எதுவும் படிக்கப்படாது.')}</p>
            <ul className="tj-points">
              <li>
                <strong>{t('Line by line', 'வரிவரியாக')}</strong>
                <span>{t('Each line is read on its own, in two halves, and joined.', 'ஒவ்வொரு வரியும் தனியாக, இரண்டு பாதிகளாகப் படிக்கப்பட்டு இணைக்கப்படும்.')}</span>
              </li>
              <li>
                <strong>{t('Three versions', 'மூன்று வடிவங்கள்')}</strong>
                <span>{t('The Tamil of the stone, today\'s Tamil and English.', 'கல்லில் உள்ள தமிழ், இன்றைய தமிழ், ஆங்கிலம்.')}</span>
              </li>
              <li>
                <strong>{t('Saved for you', 'உங்கள் கணக்கில்')}</strong>
                <span>{t('Every reading is saved to your account.', 'ஒவ்வொரு முடிவும் உங்கள் கணக்கில் சேமிக்கப்படும்.')}</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section {...sectionProps(3)}>
        <div className="tj-sticky">
          <Plaque anchorRef={el => { anchors.plaque = el }} live={plaqueLive && !locked} />
        </div>
      </section>

      <section {...sectionProps(4)}>
        <div className="tj-sticky">
          <div className="tj-card tj-card--door">
            <p className="tj-label"><span className="tj-step">03</span>{t('Result', 'முடிவு')}</p>
            <h2 id="tj-sanctum-title">{t('What you get back', 'உங்களுக்குக் கிடைப்பது')}</h2>
            <p className="tj-card-lede">{t('In about a minute the reading opens beside your photo, with the lines you chose marked on it.',
              'சுமார் ஒரு நிமிடத்தில், நீங்கள் தேர்வு செய்த வரிகள் குறிக்கப்பட்ட படத்தின் அருகிலேயே முடிவு திறக்கும்.')}</p>
            <ul className="tj-points">
              <li>
                <strong>{t('As on the stone', 'கல்லில் உள்ளபடி')}</strong>
                <span>{t('The Tamil letter for letter, line by line, then in today\'s spelling.', 'எழுத்துக்கு எழுத்து, வரிவரியாக; பின் இன்றைய எழுத்து வடிவில்.')}</span>
              </li>
              <li>
                <strong>{t('The meaning', 'பொருள்')}</strong>
                <span>{t('An English translation, with a short note on what the inscription records.', 'ஆங்கில மொழிபெயர்ப்பும், கல்வெட்டு எதைப் பதிவு செய்கிறது என்ற சிறு குறிப்பும்.')}</span>
              </li>
              <li>
                <strong>{t('Check before you cite', 'மேற்கோள் காட்டும் முன்')}</strong>
                <span>{t('It is a machine reading: have an epigraphist confirm it before you publish.', 'இது மென்பொருள் படித்தது: வெளியிடும் முன் ஒரு கல்வெட்டு அறிஞரிடம் சரிபார்த்துக்கொள்ளுங்கள்.')}</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* The blank slab in the courtyard wall: World.jsx lays the page on it in
          perspective as the visitor walks up to it, until it is the page. */}
      <div
        ref={el => { anchors.door = el }}
        className={`tj-workspace${wsOpen ? ' is-open' : ''}${quick ? ' is-quick' : ''}`}
        inert={wsOpen ? undefined : ''}
        style={flat || quick ? { visibility: wsShown ? 'visible' : 'hidden', transform: 'none' } : undefined}
      >
        <div className="tj-ws-bg wsp-page-bg" aria-hidden="true" />
        <div ref={wsScroll} className="tj-ws-scroll" data-lenis-prevent>
          <Workspace key={wsKey} reading={reading} titleId="tj-reading-title" onBack={quick ? walkAgain : backToHall}
            backLabel={quick ? t('Walk through the temple', 'கோயில் வழியே நடந்து செல்லுங்கள்') : t('Back to the introduction', 'அறிமுகத்துக்குத் திரும்பு')}
            history={<SavedReadings active={wsOpen && !locked} />} />
          <SiteInfo />
        </div>
      </div>
      {/* On a tall screen, the daylight of the courtyard the visitor steps out
          into, which clears to the page (temple3d.css; World.jsx marks the
          workspace data-light) */}
      <div className="tj-daylight" aria-hidden="true" />
    </div>
  )
}
