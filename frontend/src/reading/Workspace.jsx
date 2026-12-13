import { useEffect, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { ReadingResult } from './ReadingParts'
import { CameraIcon, useCamera } from './Camera'
import { useSlow } from '../useSlow'
import { MAX_REGIONS, Picture } from './Picture'
import { READ_MODES as MODES, ModeIcon } from './guides'
import { isPhoneOrTablet } from '../siteKind'
import { SavedPhoto } from './ReadingDetails'
import '../theme/workspace.css'

// The workspace: one page for reading one photo.
//   1. Upload: the page shows only the upload area and what makes a good photo.
//   2. Choose: once the photo is uploaded and its lines are found, a dialog
//      offers the three ways to read it (with the reason lines read best).
//      After that, a small switch beside the photo changes the way.
//   3. Read: nothing is read until Start. The result then takes the wider
//      column, Tamil beside English, with what to do next at its top.

const ACCEPT = 'image/jpeg,image/png,image/webp'

const STEPS = [
  ['Upload', 'பதிவேற்றம்'],
  ['Choose', 'தேர்வு'],
  ['Result', 'முடிவு'],
]

// Why choosing lines reads better: the wall runs on past both edges of the photo.
function WhyLines() {
  const { t } = useLang()
  return (
    <section className="wsp-why" aria-labelledby="wsp-why-title">
      <svg className="wsp-why-art" viewBox="0 0 168 64" aria-hidden="true" focusable="false">
        {[14, 26, 38, 50].map((y, i) => (
          <g key={y}>
            <line x1="2" x2="166" y1={y} y2={y} className="wall" />
            <line x1="56" x2="112" y1={y} y2={y} className={i === 1 ? 'seen is-picked' : 'seen'} />
          </g>
        ))}
        <rect x="50" y="4" width="68" height="56" rx="2" />
      </svg>
      <div>
        <h3 id="wsp-why-title">{t('Why choosing lines works better', 'வரிகளைத் தேர்வு செய்வது ஏன் சிறந்தது?')}</h3>
        <p>{t('An inscription usually runs along a whole wall, and each line finishes before the next one begins. Your photo holds only a part of each line, so a full sentence is rarely inside it. When you choose lines, each one is read on its own and you get the clearest meaning for that part.',
          'கல்வெட்டு பொதுவாகச் சுவர் முழுவதும் நீண்டு செல்லும். ஒரு வரி முழுதாக முடிந்த பிறகுதான் அடுத்த வரி தொடங்கும். உங்கள் படத்தில் ஒவ்வொரு வரியின் ஒரு பகுதி மட்டுமே இருக்கும், அதனால் முழு வாக்கியம் அதில் கிடைப்பது அரிது. வரிகளைத் தேர்வு செய்தால், ஒவ்வொரு வரியும் தனியாகப் படிக்கப்பட்டு அந்தப் பகுதிக்குத் தெளிவான பொருள் கிடைக்கும்.')}</p>
      </div>
    </section>
  )
}

// After the upload: the three ways to read, then the reason. Choosing one
// closes it. The first time a choice is needed; reopened, it can be closed.
function ModeDialog({ mode, firstTime, lines, noLines, onPick, onClose }) {
  const { t } = useLang()
  const box = useRef(null)
  const [leaving, setLeaving] = useState(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const el = box.current
    const before = document.activeElement
    // the page under the dialog stays still
    const scroller = el?.closest('.tj-ws-scroll')
    if (scroller) { scroller.style.overflow = 'hidden'; scroller.dataset.locked = '1' }
    el?.querySelector('.wsp-option:not(:disabled)')?.focus({ preventScroll: true })
    const key = e => {
      if (e.key === 'Escape' && !firstTime) { e.preventDefault(); close.current() }
      if (e.key !== 'Tab' || !el) return
      const items = [...el.querySelectorAll('button:not(:disabled)')]
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (scroller) { scroller.style.overflow = ''; delete scroller.dataset.locked }
      before?.focus?.({ preventScroll: true })
    }
  }, [firstTime])

  const pick = key => {
    if (leaving) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) { onPick(key); return }
    setLeaving(key)
    setTimeout(() => onPick(key), 260)
  }

  const n = lines.list.length
  const status = noLines
    ? t('Photo uploaded · no lines found', 'படம் பதிவேற்றப்பட்டது · வரிகள் கிடைக்கவில்லை')
    : t(`Photo uploaded · ${n} ${n === 1 ? 'line' : 'lines'} found`, `படம் பதிவேற்றப்பட்டது · ${n} வரிகள் கிடைத்தன`)

  return (
    <div className={`wsp-dialog-layer${leaving ? ' is-leaving' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget && !firstTime) onClose() }}>
      <div ref={box} className="wsp-dialog" role="dialog" aria-modal="true" aria-labelledby="wsp-dialog-title" aria-describedby="wsp-dialog-status">
        <header className="wsp-dialog-head">
          <p id="wsp-dialog-status" className="wsp-dialog-status"><span aria-hidden="true" />{status}</p>
          <h2 id="wsp-dialog-title">{t('What would you like to read?', 'எதைப் படிக்க விரும்புகிறீர்கள்?')}</h2>
          {!firstTime && (
            <button type="button" className="wsp-dialog-x" onClick={onClose} aria-label={t('Close', 'மூடு')}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
            </button>
          )}
        </header>

        <div className="wsp-options">
          {MODES.map(m => {
            const off = m.key === 'lines' && noLines
            const current = !firstTime && mode === m.key
            return (
              <button key={m.key} type="button" disabled={off}
                className={`wsp-option${current ? ' is-current' : ''}${leaving === m.key ? ' is-picked' : ''}`}
                onClick={() => pick(m.key)}>
                <span className="wsp-option-top">
                  <ModeIcon kind={m.key} />
                  {m.badge && !off && <span className="wsp-badge">{t(...m.badge)}</span>}
                </span>
                <strong>{t(...m.title)}</strong>
                <span className="wsp-option-what">{off ? t('No lines were found on this photo.', 'இந்தப் படத்தில் வரிகள் கிடைக்கவில்லை.') : t(...m.what)}</span>
                <ul className="wsp-option-points">
                  {m.points.map(p => <li key={p[0]}>{t(...p)}</li>)}
                </ul>
                <span className="wsp-option-cta">{current ? t('In use', 'இப்போது இதுதான்') : t('Select', 'தேர்வு செய்')}</span>
              </button>
            )
          })}
        </div>

        <WhyLines />
      </div>
    </div>
  )
}

function UploadIcon({ small = false }) {
  if (small) {
    return (
      <svg className="wsp-btn-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M10 13V3.5M6 7.5l4-4 4 4M3.5 12.5v2A1.5 1.5 0 0 0 5 16h10a1.5 1.5 0 0 0 1.5-1.5v-2" />
      </svg>
    )
  }
  return (
    <svg className="wsp-upload-icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect x="5" y="9" width="38" height="30" rx="3" />
      <path d="M5 33l10-9 8 7 6-5 14 11" />
      <path d="M33 4v14M27 10l6-6 6 6" className="arrow" />
    </svg>
  )
}

const TIP_ICONS = {
  straight: <><rect x="4" y="5" width="16" height="14" rx="1.5" /><path d="M12 9v6M9 12h6" /></>,
  light: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></>,
  sharp: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><path d="M8.5 15.5l2.5-7 2.5 7M9.5 13h3" /></>,
}

// Before a photo: the upload area and what makes a good photo, nothing else.
function UploadPage({ onPick, onCamera, dragging, history }) {
  const { t } = useLang()
  const handheld = isPhoneOrTablet()
  const tips = [
    ['straight', ['Straight on', 'நேராக எடுங்கள்'], ['Hold the camera level with the stone, not at an angle.', 'கேமராவைக் கல்லுக்கு நேராகப் பிடியுங்கள், சாய்வாக வேண்டாம்.']],
    ['light', ['Even light', 'சீரான வெளிச்சம்'], ['Daylight or soft side light. No flash glare.', 'பகல் வெளிச்சம் அல்லது மென்மையான பக்க வெளிச்சம். ஃபிளாஷ் வேண்டாம்.']],
    ['sharp', ['Sharp letters', 'தெளிவான எழுத்துகள்'], ['Fill the frame with the writing, in focus.', 'எழுத்துகள் படம் முழுவதும் தெளிவாகத் தெரியட்டும்.']],
  ]
  return (
    <section className="wsp-upload" aria-labelledby="wsp-upload-title">
      <div className={`wsp-drop${dragging ? ' is-over' : ''}`} onClick={onPick} role="presentation">
        <UploadIcon />
        <h2 id="wsp-upload-title">{t('Upload a photo of the inscription', 'கல்வெட்டின் படத்தைப் பதிவேற்றுங்கள்')}</h2>
        {/* on a phone or tablet the camera comes first, and there is nothing to drag */}
        <p className="wsp-drop-sub">{handheld
          ? t('Take a photo with your camera, or choose one from your photos.', 'கேமராவில் படம் எடுங்கள், அல்லது உங்கள் படங்களிலிருந்து ஒன்றைத் தேர்வு செய்யுங்கள்.')
          : t('Drag and drop it here, choose it from your device, or take one with your camera.', 'படத்தை இங்கே இழுத்து விடுங்கள், உங்கள் சாதனத்திலிருந்து தேர்வு செய்யுங்கள், அல்லது கேமராவில் படம் எடுங்கள்.')}</p>
        <div className={`wsp-drop-actions${handheld ? ' is-handheld' : ''}`}>
          <button type="button" className={`wsp-btn${handheld ? '' : ' wsp-btn--primary'}`} onClick={e => { e.stopPropagation(); onPick() }}>
            <UploadIcon small />{handheld ? t('Choose from your photos', 'படங்களிலிருந்து தேர்வு செய்') : t('Choose photo', 'படத்தைத் தேர்வு செய்')}
          </button>
          <button type="button" className={`wsp-btn${handheld ? ' wsp-btn--primary' : ''}`} onClick={e => { e.stopPropagation(); onCamera() }}>
            <CameraIcon />{t('Take a photo', 'படம் எடு')}
          </button>
        </div>
        <p className="wsp-drop-meta">{t('JPEG, PNG or WebP', 'JPEG, PNG அல்லது WebP')}</p>
      </div>

      <ul className="wsp-tips" aria-label={t('For a good result', 'நல்ல முடிவுக்கு')}>
        {tips.map(([icon, head, body]) => (
          <li key={icon}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{TIP_ICONS[icon]}</svg>
            <div><strong>{t(...head)}</strong><span>{t(...body)}</span></div>
          </li>
        ))}
      </ul>
      <p className="wsp-upload-note">{t('Stone inscriptions, copper plates, paper copies (estampages) and palm leaves all work.',
        'கல்வெட்டு, செப்பேடு, காகிதப் படி, ஓலைச்சுவடி என எதையும் பதிவேற்றலாம்.')}</p>
      {history}
    </section>
  )
}

// The small switch beside the photo, once a way has been chosen.
function ModeSwitch({ mode, setMode, noLines, onCompare }) {
  const { t } = useLang()
  return (
    <div className="wsp-switch">
      <div className="wsp-switch-head">
        <span className="wsp-label" id="wsp-switch-label">{t('Reading by', 'படிக்கும் முறை')}</span>
        <button type="button" className="wsp-link" onClick={onCompare}>{t('Compare options', 'விவரம் பார்க்க')}</button>
      </div>
      <div className="wsp-seg" role="radiogroup" aria-labelledby="wsp-switch-label">
        {MODES.map(m => (
          <button key={m.key} type="button" role="radio" aria-checked={mode === m.key}
            disabled={m.key === 'lines' && noLines} onClick={() => setMode(m.key)}>
            <ModeIcon kind={m.key} />
            <span>{t(...m.short)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function LinePicker({ lines, picked, setPicked }) {
  const { t } = useLang()
  const all = lines.list.map(l => l.id)
  const toggle = id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id].sort((a, b) => a - b)))
  return (
    <>
      <p className="wsp-howto">{t('Tap the lines on the photo, or their numbers here.', 'படத்தில் உள்ள வரிகளையோ, இங்கே உள்ள எண்களையோ தொடுங்கள்.')}</p>
      <div className="wsp-chips" role="group" aria-label={t('Lines on the photo', 'படத்தில் உள்ள வரிகள்')}>
        {lines.list.map(l => (
          <button key={l.id} type="button" className="wsp-chip" aria-pressed={picked.includes(l.id)} onClick={() => toggle(l.id)}
            aria-label={t(`Line ${l.id}`, `வரி ${l.id}`)}>{l.id}</button>
        ))}
      </div>
      <p className="wsp-count">
        <span>{t(`${picked.length} of ${all.length} lines chosen`, `${all.length} வரிகளில் ${picked.length} தேர்வு`)}</span>
        <button type="button" className="wsp-link" onClick={() => setPicked(all)}>{t('Select all', 'எல்லாம்')}</button>
        {picked.length > 0 && <button type="button" className="wsp-link" onClick={() => setPicked([])}>{t('Clear', 'நீக்கு')}</button>}
      </p>
    </>
  )
}

// While a photo is read: a page of its own. The photo, with what is being read
// marked on it and a light passing over it; beside it the three steps, where
// the reading is, how long it has taken, and a way to stop.
const PROCESS = [
  { title: ['Finding the lines', 'வரிகளைக் கண்டறிதல்'], what: ['Each line of letters is located on the photo.', 'படத்தில் உள்ள ஒவ்வொரு எழுத்து வரியும் கண்டறியப்படுகிறது.'], tau: 1.6 },
  { title: ['Reading the letters', 'எழுத்துகளைப் படித்தல்'], what: ['Each line is read on its own, in two halves, then joined.', 'ஒவ்வொரு வரியும் தனியாக, இரண்டு பாதிகளாகப் படிக்கப்பட்டு இணைக்கப்படுகிறது.'], tau: 14 },
  { title: ['Writing the meaning', 'பொருளை எழுதுதல்'], what: ['The reading is set in today’s Tamil and in English.', 'படித்தது இன்றைய தமிழிலும் ஆங்கிலத்திலும் எழுதப்படுகிறது.'], tau: 7 },
]

// A view that replaces another (the reading, then its result) starts at its
// own top: the Start button may have been far down a phone's screen.
function useBringIntoView(ref, when = true) {
  useEffect(() => {
    const el = ref.current
    if (!when || !el) return
    const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-h')) || 64
    const top = el.getBoundingClientRect().top
    if (top < head || top > innerHeight * 0.55) {
      el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }, [when]) // eslint-disable-line react-hooks/exhaustive-deps
}

// In place of the photo when it is not on this page (a reading picked up
// after a reload): the small copy kept with the reading, or a plain card.
function PhotoAway({ result }) {
  const { t } = useLang()
  if (result?.hasPhoto && result.readingId) return <SavedPhoto id={result.readingId} className="wsp-photo-kept" />
  return (
    <div className="wsp-photo-away">
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><rect x="6" y="10" width="36" height="28" rx="3" /><path d="M6 32l10-8 8 6 6-5 12 9" /><circle cx="33" cy="19" r="3" /></svg>
      <p>{t('The photo was sent before the page was reloaded, so it is not shown here.', 'பக்கம் மீண்டும் ஏற்றப்படும் முன்பே படம் அனுப்பப்பட்டது; அதனால் அது இங்கே காட்டப்படவில்லை.')}</p>
    </div>
  )
}

function ProcessView({ picture, fileName, scope, step, ahead = 0, onCancel }) {
  const { t } = useLang()
  const box = useRef(null)
  useBringIntoView(box)
  const [now, setNow] = useState(() => Date.now())
  const began = useRef(Date.now())
  const stepAt = useRef(Date.now())
  const shown = useRef(0)
  useEffect(() => { stepAt.current = Date.now() }, [step])
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id) }, [])
  const s = Math.min(Math.max(step, 0), PROCESS.length - 1)
  // an estimate: each step is a third of the bar, and within a step the bar
  // creeps towards the next without reaching it until the step is done. It
  // never goes back within a reading; a step that goes back starts it afresh.
  const lastStep = useRef(s)
  if (s < lastStep.current) shown.current = 0
  lastStep.current = s
  const inStep = Math.max(0, (now - stepAt.current) / 1000)
  shown.current = Math.max(shown.current, (s + 0.9 * (1 - Math.exp(-inStep / PROCESS[s].tau))) / PROCESS.length)
  const secs = Math.max(0, Math.floor((now - began.current) / 1000))
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
  const check = <svg viewBox="0 0 16 16" focusable="false"><path d="M4 8.5l2.6 2.6L12 5.5" /></svg>
  return (
    <section ref={box} className="wsp-process" aria-labelledby="wsp-process-title">
      <div className="wsp-process-media">
        {picture}
        <dl className="wsp-process-meta">
          <div><dt>{t('Photo', 'படம்')}</dt><dd>{fileName}</dd></div>
          <div><dt>{t('Reading', 'படிப்பது')}</dt><dd>{scope}</dd></div>
        </dl>
      </div>

      <div className="wsp-process-panel">
        <p className="wsp-process-kicker"><span className="wsp-live" aria-hidden="true" />{t(`Reading · step ${s + 1} of ${PROCESS.length}`, `படிக்கப்படுகிறது · படி ${s + 1} / ${PROCESS.length}`)}</p>
        <h2 id="wsp-process-title">{t('Reading your inscription', 'உங்கள் கல்வெட்டு படிக்கப்படுகிறது')}</h2>
        <p className="wsp-process-lede">{t(`Now reading: ${scope}. This usually takes under a minute; large photos can take a little longer.`,
          `இப்போது படிப்பது: ${scope}. பொதுவாக ஒரு நிமிடத்துக்குள் முடியும்; பெரிய படங்களுக்குச் சற்று நேரம் ஆகலாம்.`)}</p>

        <div className="wsp-meter" role="progressbar" aria-label={t('Progress', 'முன்னேற்றம்')} aria-valuemin={1} aria-valuemax={PROCESS.length}
          aria-valuenow={s + 1} aria-valuetext={t(`Step ${s + 1} of ${PROCESS.length}: ${PROCESS[s].title[0]}`, `படி ${s + 1} / ${PROCESS.length}: ${PROCESS[s].title[1]}`)}>
          <span style={{ transform: `scaleX(${shown.current.toFixed(4)})` }} />
        </div>
        <p className="wsp-meter-row">
          <span>{ahead > 0
            ? t(`Waiting for its turn: ${ahead} ${ahead === 1 ? 'reading' : 'readings'} ahead`, `வரிசையில் காத்திருக்கிறது: முன்னால் ${ahead} வாசிப்புகள்`)
            : <>{t(...PROCESS[s].title)}…</>}</span>
          <span className="wsp-clock"><span className="visually-hidden">{t('Time taken', 'ஆன நேரம்')} </span>{clock}</span>
        </p>

        <ol className="wsp-stepper" role="status" aria-live="polite">
          {PROCESS.map((p, i) => {
            const state = i < s ? 'done' : i === s ? 'now' : 'next'
            return (
              <li key={p.title[0]} className={`is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
                <span className="wsp-stepper-mark" aria-hidden="true">{state === 'done' ? check : state === 'now' ? <span className="wsp-spin" /> : i + 1}</span>
                <span className="wsp-stepper-text"><strong>{t(...p.title)}</strong><span>{t(...p.what)}</span></span>
                <span className="wsp-stepper-state">{state === 'done' ? t('Done', 'முடிந்தது') : state === 'now' ? t('In progress', 'நடக்கிறது') : t('Next', 'அடுத்து')}</span>
              </li>
            )
          })}
        </ol>

        <div className="wsp-process-foot">
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5" /><path d="M10 9v4.5M10 6.4v.1" /></svg>
          <p>{t('You can leave or close this page: the reading carries on, and is saved to your readings as soon as it is ready. Come back to see it here.',
            'இந்தப் பக்கத்தை விட்டுச் செல்லலாம் அல்லது மூடலாம்: வாசிப்பு தொடரும், முடிந்ததும் உங்கள் முடிவுகளில் சேமிக்கப்படும். திரும்பி வந்தால் இங்கேயே பார்க்கலாம்.')}</p>
          <button type="button" className="wsp-btn wsp-btn--small" onClick={onCancel}>{t('Stop reading', 'படிப்பதை நிறுத்து')}</button>
        </div>
      </div>
    </section>
  )
}

// history: what to show under the upload area (the visitor's saved readings)
export default function Workspace({ reading, onBack, backLabel, titleId = 'wsp-title', history = null }) {
  const { t } = useLang()
  const { url, name, stage, step, ahead, result, error, busy, lines, resumed, keepPhoto, setKeepPhoto, choose, start, edit, retryTranslation } = reading
  const [mode, setMode] = useState(null) // lines | regions | whole, once chosen
  const [dialog, setDialog] = useState(false)
  const [picked, setPicked] = useState([])
  const [regions, setRegions] = useState([])
  const [read, setRead] = useState(null) // what the reading under way (or done) covers
  const [dragging, setDragging] = useState(false)
  const input = useRef(null)
  const pick = () => input.current?.click()
  const take = f => { if (f && f.type?.startsWith('image/')) choose(f) }
  // the camera: first how to photograph the stone, then the camera itself
  const camera = useCamera(take, pick)
  const snap = camera.open

  // a new photo: nothing chosen yet
  useEffect(() => { setPicked([]); setRegions([]); setMode(null); setRead(null); setDialog(false) }, [url])
  const found = lines.status === 'done' || lines.status === 'error'
  const waking = useSlow(stage === 'ready' && !found) // finding lines is quick unless the server slept
  const noLines = lines.status === 'error' || (lines.status === 'done' && lines.list.length === 0)
  // once the photo is uploaded and its lines are found, ask how to read it
  useEffect(() => { if (stage === 'ready' && found && !mode) setDialog(true) }, [stage, found, mode])

  const chosenLines = lines.list.filter(l => picked.includes(l.id))
  const canStart = mode === 'whole' || (mode === 'lines' ? chosenLines.length > 0 : mode === 'regions' && regions.length > 0)
  const go = () => {
    if (!canStart) return
    setRead({ mode, picked, regions })
    start(mode === 'lines' ? { kind: 'lines', lines: chosenLines } : mode === 'regions' ? { kind: 'regions', regions: regions.map(r => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) })) } : { kind: 'whole' })
  }

  const current = stage === 'empty' ? 0 : stage === 'done' || busy ? 2 : 1
  const live = stage === 'ready' && !!mode
  const view = stage === 'ready' || !read ? { mode, picked, regions } : read
  // what a reading picked up after a reload covers (from its job), or the last one's
  const after = resumed || result
  const readScope = read ? null
    : after?.choice === 'lines' && after.labels?.length ? { mode: 'lines', picked: after.labels, regions: [] }
      : after?.choice === 'regions' ? { mode: 'regions', picked: [], regions: [{}] }
        : { mode: 'whole', picked: [], regions: [] }
  const scope = v => (v.mode === 'lines'
    ? t(v.picked.length === 1 ? `line ${v.picked[0]}` : `lines ${v.picked.join(', ')}`, v.picked.length === 1 ? `வரி ${v.picked[0]}` : `வரிகள் ${v.picked.join(', ')}`)
    : v.mode === 'regions'
      ? t(v.regions.length === 1 ? 'the area you marked' : `the ${v.regions.length} areas you marked`, v.regions.length === 1 ? 'நீங்கள் குறித்த பகுதி' : `நீங்கள் குறித்த ${v.regions.length} பகுதிகள்`)
      : t('the whole photo', 'முழுப் படம்'))

  return (
    <div
      className={`wsp wsp--${stage === 'empty' ? 'upload' : 'desk'}`}
      onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
      onDrop={e => { e.preventDefault(); setDragging(false); if (!busy) take(e.dataTransfer.files?.[0]) }}
    >
      <input ref={input} type="file" accept={ACCEPT} hidden onChange={e => { take(e.target.files?.[0]); e.target.value = '' }} />

      <header className="wsp-head">
        <div className="wsp-titles">
          <p className="wsp-kicker">{t('Workspace', 'பணியிடம்')}</p>
          <h1 id={titleId}>{t('Read an inscription', 'கல்வெட்டைப் படியுங்கள்')}</h1>
        </div>
        <ol className="wsp-steps" aria-label={t('Steps', 'படிகள்')}>
          {STEPS.map(([en, ta], i) => (
            <li key={en} className={i < current ? 'is-done' : i === current ? 'is-now' : undefined} aria-current={i === current ? 'step' : undefined}>
              <span aria-hidden="true">{i + 1}</span>{t(en, ta)}
            </li>
          ))}
        </ol>
        {onBack && <button type="button" className="wsp-back" onClick={onBack}><span aria-hidden="true">↑</span> {backLabel}</button>}
      </header>

      {stage === 'empty' ? <UploadPage onPick={pick} onCamera={snap} dragging={dragging} history={history} /> : busy ? (
        <ProcessView
          picture={url
            ? <Picture url={url} lines={lines} mode={view.mode} picked={view.picked} regions={view.regions} live={false} busy phase={Math.min(Math.max(step, 0), 2)} />
            : <PhotoAway />}
          fileName={name} scope={scope(read || readScope)} step={step} ahead={ahead} onCancel={edit} />
      ) : (
        <div className={`wsp-desk${dragging ? ' is-over' : ''}${stage === 'done' && result ? ' is-done' : ''}`}>
          <section className="wsp-stage" aria-label={t('Your photo', 'உங்கள் படம்')}>
            {!url ? <PhotoAway result={result} /> : <Picture url={url} lines={lines} mode={view.mode} picked={view.picked} regions={view.regions} live={live} busy={busy}
              scanning={stage === 'ready' && !found}
              onToggle={id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id].sort((a, b) => a - b)))}
              onAddRegion={r => setRegions(rs => [...rs, r].slice(0, MAX_REGIONS))}
              onRemoveRegion={i => setRegions(rs => rs.filter((_, k) => k !== i))} />}
            <div className="wsp-file">
              <span>{name}</span>
              <span className="wsp-file-actions">
                <button type="button" className="wsp-link" onClick={pick} disabled={busy}>{t('Change photo', 'படத்தை மாற்று')}</button>
                <button type="button" className="wsp-link" onClick={snap} disabled={busy}>{t('Take a new photo', 'புதிய படம் எடு')}</button>
              </span>
            </div>
          </section>

          <aside className="wsp-panel" aria-live="polite">
            {stage === 'ready' && !found && (
              <div className="wsp-card wsp-wait">
                <span className="wsp-spin" aria-hidden="true" />
                <div>
                  <strong>{t('Uploading your photo', 'படம் பதிவேற்றப்படுகிறது')}</strong>
                  <span>{t('Finding the lines on it…', 'அதில் உள்ள வரிகள் கண்டறியப்படுகின்றன…')}</span>
                  {waking && <span className="wsp-wake">{t('The reading service is waking up after a quiet spell. The first photo can take up to a minute.', 'சிறிது நேரம் யாரும் பயன்படுத்தாததால் படிக்கும் சேவை தொடங்குகிறது. முதல் படத்துக்கு ஒரு நிமிடம் வரை ஆகலாம்.')}</span>}
                </div>
              </div>
            )}

            {live && (
              <div className="wsp-card">
                <ModeSwitch mode={mode} setMode={setMode} noLines={noLines} onCompare={() => setDialog(true)} />
                <div className="wsp-controls">
                  {mode === 'lines' && <LinePicker lines={lines} picked={picked} setPicked={setPicked} />}
                  {mode === 'regions' && (
                    <>
                      {noLines && <p className="wsp-warn">{t('No lines were found on this photo. Mark the area you want, or read the whole photo.', 'இந்தப் படத்தில் வரிகள் கிடைக்கவில்லை. வேண்டிய பகுதியைக் குறியுங்கள், அல்லது முழுப் படத்தையும் படியுங்கள்.')}</p>}
                      <p className="wsp-howto">{t(`Drag on the photo to draw a box. You can mark up to ${MAX_REGIONS} areas.`, `படத்தின் மேல் இழுத்து ஒரு கட்டம் வரையுங்கள். ${MAX_REGIONS} பகுதிகள் வரை குறிக்கலாம்.`)}</p>
                      {regions.length > 0 && (
                        <ul className="wsp-regions">
                          {regions.map((_, i) => (
                            <li key={i}>
                              <span>{t(`Area ${i + 1}`, `பகுதி ${i + 1}`)}</span>
                              <button type="button" className="wsp-link" onClick={() => setRegions(rs => rs.filter((__, k) => k !== i))}>{t('Remove', 'நீக்கு')}</button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                  {mode === 'whole' && <p className="wsp-howto">{t('Every line on the photo is read, from top to bottom. For the clearest meaning of one part, choose its lines instead.', 'படத்தில் உள்ள எல்லா வரிகளும் மேலிருந்து கீழாகப் படிக்கப்படும். ஒரு பகுதிக்குத் தெளிவான பொருள் வேண்டுமென்றால், அதன் வரிகளைத் தேர்வு செய்யுங்கள்.')}</p>}
                </div>
                <label className="wsp-keep">
                  <input type="checkbox" checked={keepPhoto} onChange={e => setKeepPhoto(e.target.checked)} />
                  <span>
                    <strong>{t('Keep a small copy of the photo with this reading', 'இந்த முடிவுடன் படத்தின் சிறு நகலை வைத்திரு')}</strong>
                    <span>{t('Only if you tick this. It is kept in your account, without its location, and you can delete it at any time.', 'இதைத் தேர்வு செய்தால் மட்டுமே. இடவிவரம் நீக்கப்பட்டு உங்கள் கணக்கில் வைக்கப்படும்; எப்போது வேண்டுமானாலும் நீக்கலாம்.')}</span>
                  </span>
                </label>
                <div className="wsp-start-row">
                  <button type="button" className="wsp-btn wsp-btn--primary wsp-start" disabled={!canStart} onClick={go}>
                    {t('Start reading', 'படிக்கத் தொடங்கு')}
                  </button>
                  <p className="wsp-start-note">
                    {canStart
                      ? t(`Will read ${scope({ mode, picked, regions })}.`, `${scope({ mode, picked, regions })} படிக்கப்படும்.`)
                      : mode === 'lines' ? t('Choose at least one line.', 'குறைந்தது ஒரு வரியைத் தேர்வு செய்யுங்கள்.') : t('Draw a box on the photo first.', 'முதலில் படத்தில் ஒரு கட்டம் வரையுங்கள்.')}
                  </p>
                </div>
              </div>
            )}

            {stage !== 'empty' && stage !== 'ready' && stage !== 'done' && read && (
              <p className="wsp-reading-of">
                <span className="wsp-reading-dot" aria-hidden="true" />
                {busy ? t('Reading', 'படிக்கப்படுகிறது') : t('Read', 'படித்தது')}: <strong>{scope(view)}</strong>
              </p>
            )}

            {stage === 'error' && (
              <div className="wsp-card wsp-error" role="alert">
                <p>{error}</p>
                <div className="wsp-actions">
                  <button type="button" className="wsp-btn wsp-btn--primary" onClick={edit}>{t('Back to your choice', 'தேர்வுக்குத் திரும்பு')}</button>
                  <button type="button" className="wsp-btn" onClick={pick}>{t('Use another photo', 'வேறு படம்')}</button>
                </div>
              </div>
            )}

            {stage === 'done' && result && (
              <ReadingResult result={result} scope={scope(read || readScope)} onRetryTranslation={retryTranslation} photo={url}
                actions={(
                  <>
                    <button type="button" className="wsp-btn wsp-btn--primary" onClick={edit}>{t('Read another part', 'வேறு பகுதியைப் படி')}</button>
                    <button type="button" className="wsp-btn" onClick={pick}>{t('New photo', 'புதிய படம்')}</button>
                  </>
                )} />
            )}
          </aside>
        </div>
      )}

      {dialog && !camera.active && stage === 'ready' && found && (
        <ModeDialog mode={mode} firstTime={!mode} lines={lines} noLines={noLines}
          onPick={k => { setMode(k); setDialog(false) }} onClose={() => setDialog(false)} />
      )}
      {camera.ui}
    </div>
  )
}
