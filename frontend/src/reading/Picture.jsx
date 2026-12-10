import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../i18n'

// The photo of the inscription, with what is chosen drawn over it in the
// photo's own pixels (the service's coordinates): lines to tap, areas to drag
// out, and, while it is read, what is being read. Shared by the temple site's
// workspace (Workspace.jsx) and the simple site (mobile/). Its look comes from
// the page that uses it (the .wsp-pic rules in workspace.css or mobile.css).

export const MAX_REGIONS = 8

// While a photo is read, what is being read is shown on it, step by step:
// finding the lines (the chosen ones outlined, the rest dimmed), reading the
// letters (a reading head travels along each chosen line in turn, top to
// bottom), writing the meaning (the lines read are filled in).
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function ReadingMarks({ targets, phase, W, H, id }) {
  const corner = Math.min(W, H) * 0.06, inset = Math.min(W, H) * 0.025
  const still = reducedMotion()
  const n = targets.length
  const SWEEP = 1.6 // seconds per line; the lines are read one after another
  return (
    <g className={`wsp-reading is-phase-${phase}`}>
      <defs>
        <linearGradient id={`${id}-head`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#ffd98f" stopOpacity="0" />
          <stop offset="0.75" stopColor="#ffd98f" stopOpacity="0.28" />
          <stop offset="0.97" stopColor="#fff1cf" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff1cf" stopOpacity="0" />
        </linearGradient>
        {targets.map((tg, i) => (
          <clipPath key={i} id={`${id}-c${i}`}>
            {tg.pts ? <polygon points={tg.pts} /> : <rect x={tg.x} y={tg.y} width={tg.w} height={tg.h} />}
          </clipPath>
        ))}
      </defs>
      {/* the frame: four corner marks, as on a document being examined */}
      <path className="wsp-corners" vectorEffect="non-scaling-stroke"
        d={`M${inset} ${inset + corner}V${inset}H${inset + corner} M${W - inset - corner} ${inset}H${W - inset}V${inset + corner} M${W - inset} ${H - inset - corner}V${H - inset}H${W - inset - corner} M${inset + corner} ${H - inset}H${inset}V${H - inset - corner}`} />
      {phase === 1 && targets.map((tg, i) => {
        const band = Math.max(tg.w * 0.16, tg.h * 1.2)
        return (
          <g key={i} clipPath={`url(#${id}-c${i})`}>
            <rect className="wsp-readhead" x={still ? tg.x + tg.w - band : tg.x - band} y={tg.y} width={band} height={tg.h} fill={`url(#${id}-head)`}>
              {!still && (
                <animate attributeName="x" values={`${tg.x - band};${tg.x - band};${tg.x + tg.w};${tg.x + tg.w}`}
                  keyTimes={`0;${(i / n).toFixed(4)};${((i + 1) / n).toFixed(4)};1`} dur={`${SWEEP * n}s`} repeatCount="indefinite" />
              )}
            </rect>
          </g>
        )
      })}
      {phase === 2 && targets.map((tg, i) => (
        tg.pts ? <polygon key={i} className="wsp-read" points={tg.pts} vectorEffect="non-scaling-stroke" />
          : <rect key={i} className="wsp-read" x={tg.x} y={tg.y} width={tg.w} height={tg.h} vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  )
}

// The photo with what is chosen drawn over it, in the photo's own pixels
// (the service's coordinates): lines to tap, areas to drag out.
export function Picture({ url, lines, mode, picked, regions, live, busy, phase = 0, scanning, onToggle, onAddRegion, onRemoveRegion }) {
  const { t } = useLang()
  const [nat, setNat] = useState(null)
  const svg = useRef(null)
  const drag = useRef(null)
  const [draft, setDraft] = useState(null)
  const maskId = `wsp-mask${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const img = useRef(null)
  const [shownW, setShownW] = useState(0) // the photo's width on screen, in CSS pixels
  useEffect(() => { setNat(null) }, [url])
  useEffect(() => {
    const el = img.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setShownW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const W = lines.width || nat?.w
  const H = lines.height || nat?.h
  const unit = W && H ? Math.max(W, H) / 100 : 1
  const perPx = W && shownW ? W / shownW : 0 // photo pixels per screen pixel
  // a line's number must stay readable on a small screen (at least ~19px across),
  // but never so big that it covers its neighbour's number
  const mids = lines.list.map(l => (l.pts[0][1] + l.pts[3][1]) / 2)
  const markR = (l, i) => {
    let r = Math.max((l.up + l.down) * 0.3, unit * 1.1, perPx * 9.5)
    const near = Math.min(...mids.map((y, k) => (k === i ? Infinity : Math.abs(y - mids[i]))))
    if (Number.isFinite(near)) r = Math.min(r, Math.max(near * 0.48, (l.up + l.down) * 0.3))
    return r
  }

  const toPoint = e => {
    const m = svg.current.getScreenCTM()
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) }
  }
  const drawing = live && mode === 'regions'
  const down = e => {
    if (!drawing || e.button > 0 || regions.length >= MAX_REGIONS) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toPoint(e)
    drag.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }
    setDraft(drag.current)
  }
  const move = e => {
    if (!drag.current) return
    const p = toPoint(e)
    drag.current = { ...drag.current, x1: p.x, y1: p.y }
    setDraft(drag.current)
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    setDraft(null)
    if (!d) return
    const r = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) }
    if (r.w > W * 0.02 && r.h > H * 0.02) onAddRegion(r)
  }

  const shown = !mode ? [] : mode === 'lines' ? lines.list.filter(l => live || picked.includes(l.id)) : mode === 'whole' ? lines.list : []
  const holes = mode === 'lines' ? lines.list.filter(l => picked.includes(l.id)) : []
  const dim = (mode === 'lines' && holes.length > 0) || (mode === 'regions' && regions.length > 0)
  // what is being read, top to bottom: the chosen lines, the marked areas, or
  // every line of the photo (the whole photo if none were found)
  const targets = !busy || !W || !H ? [] : (() => {
    const fromLine = l => {
      const xs = l.pts.map(p => p[0]), ys = l.pts.map(p => p[1])
      const x = Math.min(...xs), y = Math.min(...ys)
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, pts: l.pts.map(p => p.join(',')).join(' '), top: y }
    }
    const list = mode === 'lines' ? holes.map(fromLine)
      : mode === 'regions' ? regions.map(r => ({ ...r, top: r.y }))
        : lines.list.length ? lines.list.map(fromLine) : [{ x: 0, y: 0, w: W, h: H, top: 0 }]
    return list.sort((a, b) => a.top - b.top)
  })()

  return (
    <div className={`wsp-pic${live ? ' is-live' : ''}${busy ? ` is-reading is-phase-${phase}` : ''} wsp-pic--${mode || 'none'}`}>
      <img ref={img} src={url} alt={t('Your photo of the inscription', 'நீங்கள் பதிவேற்றிய கல்வெட்டுப் படம்')} draggable={false}
        onLoad={e => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
      {W && H && (
        <svg ref={svg} className="wsp-overlay" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {dim && (
            <>
              <defs>
                <mask id={maskId}>
                  <rect width={W} height={H} fill="#fff" />
                  {holes.map(l => <polygon key={l.id} points={l.pts.map(p => p.join(',')).join(' ')} fill="#000" />)}
                  {mode === 'regions' && regions.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill="#000" />)}
                </mask>
              </defs>
              <rect className="wsp-dim" width={W} height={H} mask={`url(#${maskId})`} />
            </>
          )}
          {shown.map(l => {
            const on = mode === 'whole' || picked.includes(l.id)
            const r = markR(l, lines.list.indexOf(l))
            const x0 = l.pts[0][0]
            const cy = (l.pts[0][1] + l.pts[3][1]) / 2
            const cx = x0 > r * 2.6 ? x0 - r * 1.35 : x0 + r * 1.15
            return (
              <g key={l.id} className={`wsp-line${on ? ' is-on' : ''}${mode === 'whole' ? ' is-faint' : ''}`}
                onClick={live && mode === 'lines' ? () => onToggle(l.id) : undefined}>
                <polygon points={l.pts.map(p => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />
                {mode === 'lines' && (
                  <>
                    <circle cx={cx} cy={cy} r={r} vectorEffect="non-scaling-stroke" />
                    <text x={cx} y={cy} fontSize={r * 1.15} textAnchor="middle" dominantBaseline="central">{l.id}</text>
                  </>
                )}
              </g>
            )
          })}
          {mode === 'regions' && regions.map((r, i) => {
            const k = Math.max(unit * 1.6, perPx * 15) // at least ~15px on screen
            return (
              <g key={i} className="wsp-region">
                <rect x={r.x} y={r.y} width={r.w} height={r.h} vectorEffect="non-scaling-stroke" />
                <text x={r.x + k * 0.5} y={r.y + k * 0.55} fontSize={k} dominantBaseline="hanging">{i + 1}</text>
                {live && (
                  <g className="wsp-region-x" onPointerDown={e => e.stopPropagation()} onClick={() => onRemoveRegion(i)}>
                    <circle cx={r.x + r.w} cy={r.y} r={k * 0.75} vectorEffect="non-scaling-stroke" />
                    <path d={`M${r.x + r.w - k * 0.3} ${r.y - k * 0.3} l${k * 0.6} ${k * 0.6} m0 ${-k * 0.6} l${-k * 0.6} ${k * 0.6}`} vectorEffect="non-scaling-stroke" />
                  </g>
                )}
              </g>
            )
          })}
          {draft && (
            <rect className="wsp-draft" x={Math.min(draft.x0, draft.x1)} y={Math.min(draft.y0, draft.y1)}
              width={Math.abs(draft.x1 - draft.x0)} height={Math.abs(draft.y1 - draft.y0)} vectorEffect="non-scaling-stroke" />
          )}
          {busy && <ReadingMarks targets={targets} phase={phase} W={W} H={H} id={maskId} />}
        </svg>
      )}
      {/* while the photo is uploaded and its lines found: a thin running bar along its foot */}
      {scanning && <span className="wsp-pic-busy" aria-hidden="true" />}
    </div>
  )
}
