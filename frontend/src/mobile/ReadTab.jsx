import { useEffect, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { useSlow } from '../useSlow'
import { MAX_REGIONS, Picture } from '../reading/Picture'
import { Bilingual, ContextNote, CopyButton, NoTranslation, Reveal, SavedNote, useResultDetails } from '../reading/ReadingParts'
import ReadingActions from '../reading/ReadingActions'
import { SavedPhoto } from '../reading/ReadingDetails'
import { fromResult } from '../reading/sheet'
import { isPhoneOrTablet } from '../siteKind'
import { useBackStep } from './back'
import { ActionBar, FlowBar, Icon, Sheet, Spinner } from './ui'
import { GUIDE_TIPS, GoodShot, ModeIcon, READ_MODES } from '../reading/guides'
import ReportReading from '../reading/ReportReading'

// the report form (reading/ReportReading.jsx) in the phone site's style
const REPORT_LOOK = {
  wrap: 'm-report', open: 'm-btn m-btn--block m-report-open', form: 'm-report-form', title: 'm-report-title', kinds: 'm-report-kinds', kind: 'm-report-kind',
  field: 'm-field', hint: 'm-field-hint', error: 'm-acct-error', ok: 'm-report-ok', actions: 'm-acct-actions',
  btn: 'm-btn m-btn--grow', primary: 'm-btn m-btn--primary m-btn--grow',
}

// Reading one photo, as a task of its own screens:
//   start   – take a photo, or choose one; the camera opens after a sheet on
//             how to photograph a stone (as on the temple site);
//   choose  – the photo, its lines found; a sheet asks what to read (the
//             first time for each photo), then tap the lines (or mark an
//             area, or take the whole photo), then Start;
//   reading – what is being read, step by step;
//   result  – the Tamil as read, and its meaning in Tamil and in English, to
//             copy, share or print, with a title, place and notes to add.
// The reading itself (useInscriptionReading) belongs to the signed-in screens,
// so it carries on while the visitor looks at another tab; it runs on the
// server, so it also carries on if the page is closed, and comes back here.

const ACCEPT = 'image/jpeg,image/png,image/webp'

const MODES = [
  { key: 'lines', label: ['Lines', 'வரிகள்'], best: true },
  { key: 'regions', label: ['Area', 'பகுதி'] },
  { key: 'whole', label: ['Whole photo', 'முழுப் படம்'] },
]

const PROCESS = [
  { title: ['Finding the lines', 'வரிகளைக் கண்டறிதல்'], tau: 1.6 },
  { title: ['Reading the letters', 'எழுத்துகளைப் படித்தல்'], tau: 14 },
  { title: ['Writing the meaning', 'பொருளை எழுதுதல்'], tau: 7 },
]

// An estimate of how far the reading is: each step a third of the bar; within
// a step the bar creeps towards the next without reaching it.
function useProgress(step) {
  const [now, setNow] = useState(() => Date.now())
  const began = useRef(Date.now())
  const stepAt = useRef(Date.now())
  const shown = useRef(0)
  const last = useRef(0)
  useEffect(() => { stepAt.current = Date.now() }, [step])
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id) }, [])
  const s = Math.min(Math.max(step, 0), PROCESS.length - 1)
  if (s < last.current) shown.current = 0
  last.current = s
  const inStep = Math.max(0, (now - stepAt.current) / 1000)
  shown.current = Math.max(shown.current, (s + 0.9 * (1 - Math.exp(-inStep / PROCESS[s].tau))) / PROCESS.length)
  const secs = Math.max(0, Math.floor((now - began.current) / 1000))
  return { s, frac: shown.current, clock: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` }
}

function Start({ onCamera, onGallery, phone, dragging }) {
  const { t } = useLang()
  const tips = [
    ['level', t('Straight on', 'நேராக'), t('Hold the phone level with the stone, not at an angle.', 'கைபேசியைக் கல்லுக்கு நேராகப் பிடியுங்கள், சாய்வாக வேண்டாம்.')],
    ['light', t('Soft side light', 'பக்க வெளிச்சம்'), t('Daylight from one side shows the carving best. No flash.', 'ஒரு பக்கப் பகல் வெளிச்சத்தில் செதுக்கல் நன்றாகத் தெரியும். ஃபிளாஷ் வேண்டாம்.')],
    ['frame', t('Fill the frame', 'சட்டம் நிறைய'), t('Come close, so the letters fill the picture and are sharp.', 'எழுத்துகள் படம் முழுவதும் தெளிவாக வரும்படி அருகில் செல்லுங்கள்.')],
  ]
  return (
    <section className={`m-start${dragging ? ' is-over' : ''}`} aria-labelledby="m-start-title">
      <h1 id="m-start-title" className="m-title">{t('Read an inscription', 'கல்வெட்டைப் படியுங்கள்')}</h1>
      <p className="m-lede">{t('Take a photo of the inscription, or choose one you already have.', 'கல்வெட்டைப் படம் எடுங்கள், அல்லது ஏற்கெனவே உள்ள படத்தைத் தேர்வு செய்யுங்கள்.')}</p>

      <div className="m-start-actions">
        {phone && (
          <button type="button" className="m-btn m-btn--primary m-btn--block m-btn--tall" onClick={onCamera}>
            <Icon name="camera" />{t('Take a photo', 'படம் எடு')}
          </button>
        )}
        <button type="button" className={`m-btn m-btn--block m-btn--tall${phone ? '' : ' m-btn--primary'}`} onClick={onGallery}>
          <Icon name="image" />{phone ? t('Choose from your photos', 'படத்தைத் தேர்வு செய்') : t('Choose a photo', 'படத்தைத் தேர்வு செய்')}
        </button>
        {!phone && <p className="m-start-drop">{t('or drop a photo anywhere on this page', 'அல்லது படத்தை இந்தப் பக்கத்தில் இழுத்து விடுங்கள்')}</p>}
      </div>

      <section className="m-tips" aria-labelledby="m-tips-title">
        <h2 id="m-tips-title" className="m-section-title">{t('For a clear reading', 'தெளிவான முடிவுக்கு')}</h2>
        <ul>
          {tips.map(([icon, head, body]) => (
            <li key={icon}>
              <Icon name={icon} />
              <span><strong>{head}</strong><span>{body}</span></span>
            </li>
          ))}
        </ul>
        <p className="m-small">{t('Stone inscriptions, copper plates, paper copies (estampages) and palm leaves all work.',
          'கல்வெட்டு, செப்பேடு, காகிதப் படி, ஓலைச்சுவடி என எதையும் படிக்கலாம்.')}</p>
      </section>
    </section>
  )
}

// Before the camera opens: what makes a good photo of an inscription.
function PhotoGuide({ onAccept, onClose }) {
  const { t } = useLang()
  return (
    <Sheet labelId="m-guide-title" onClose={onClose} focus=".m-guide-go"
      eyebrow={t('Before you take the photo', 'படம் எடுக்கும் முன்')} eyebrowTone="tip"
      title={t('How to photograph an inscription', 'கல்வெட்டை எப்படிப் படம் எடுப்பது')}
      foot={(
        <>
          <p className="m-sheet-note"><Icon name="info" />{t('Your phone’s camera will open. Take the photo there and confirm it, and it comes straight back here.',
            'உங்கள் போனின் கேமரா திறக்கும். அங்கே படம் எடுத்து உறுதி செய்தால், அது நேராக இங்கே வந்துவிடும்.')}</p>
          <div className="m-sheet-actions">
            <button type="button" className="m-btn" onClick={onClose}>{t('Cancel', 'ரத்து செய்')}</button>
            <button type="button" className="m-btn m-btn--primary m-btn--grow m-guide-go" onClick={onAccept}>
              <Icon name="camera" />{t('Got it, open camera', 'சரி, கேமராவைத் திற')}
            </button>
          </div>
        </>
      )}>
      <figure className="m-guide-figure">
        <GoodShot className="m-guide-art" />
        <figcaption>{t('Square on, close, lit from the side.', 'நேராக, அருகில், பக்க வெளிச்சத்தில்.')}</figcaption>
      </figure>
      <ol className="m-guide-tips">
        {GUIDE_TIPS.map(tip => (
          <li key={tip.title[0]}>
            <svg className="m-guide-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{tip.icon}</svg>
            <span><strong>{t(...tip.title)}</strong><span>{t(...tip.text)}</span></span>
          </li>
        ))}
      </ol>
    </Sheet>
  )
}

// Once the lines are found: the three ways to read the photo, and why lines
// read best. Choosing one closes it; closed without a choice, the best way
// (or, with no lines found, the whole photo) is kept.
function ModeSheet({ mode, lines, noLines, onPick, onClose }) {
  const { t } = useLang()
  const n = lines.list.length
  return (
    <Sheet labelId="m-modes-title" onClose={onClose} focus=".m-option:not(:disabled)"
      eyebrow={noLines
        ? t('Photo uploaded · no lines found', 'படம் பதிவேற்றப்பட்டது · வரிகள் கிடைக்கவில்லை')
        : t(`Photo uploaded · ${n} ${n === 1 ? 'line' : 'lines'} found`, `படம் பதிவேற்றப்பட்டது · ${n} வரிகள் கிடைத்தன`)}
      eyebrowTone={noLines ? 'warn' : 'ok'}
      title={t('What would you like to read?', 'எதைப் படிக்க விரும்புகிறீர்கள்?')}>
      <div className="m-options" role="group" aria-label={t('Ways to read', 'படிக்கும் வழிகள்')}>
        {READ_MODES.map(m => {
          const off = m.key === 'lines' && noLines
          const best = m.badge && !off
          return (
            <button key={m.key} type="button" className={`m-option${best ? ' is-best' : ''}`} disabled={off}
              aria-current={mode === m.key ? 'true' : undefined} onClick={() => onPick(m.key)}>
              <ModeIcon kind={m.key} className="m-mode-icon" />
              <span className="m-option-text">
                <span className="m-option-head">
                  <strong>{t(...m.title)}</strong>
                  {best && <span className="m-option-badge">{t(...m.badge)}</span>}
                </span>
                <span className="m-option-what">{off ? t('No lines were found on this photo.', 'இந்தப் படத்தில் வரிகள் கிடைக்கவில்லை.') : t(...m.what)}</span>
                {!off && <span className="m-option-points">{m.points.map(pt => t(...pt)).join(' · ')}</span>}
              </span>
              <Icon name="chevron" className="m-icon m-option-go" />
            </button>
          )
        })}
      </div>
      {!noLines && <WhyLines />}
    </Sheet>
  )
}

function WhyLines() {
  const { t } = useLang()
  return (
    <details className="m-why">
      <summary><Icon name="info" />{t('Why choosing lines reads better', 'வரிகளைத் தேர்வு செய்வது ஏன் சிறந்தது?')}<Icon name="chevron" className="m-icon m-why-chev" /></summary>
      <p>{t('An inscription usually runs along a whole wall, and each line finishes before the next begins. Your photo holds only part of each line, so a full sentence is rarely inside it. Read line by line, each part gets its clearest meaning.',
        'கல்வெட்டு பொதுவாகச் சுவர் முழுவதும் நீண்டு செல்லும்; ஒரு வரி முடிந்த பிறகுதான் அடுத்த வரி தொடங்கும். உங்கள் படத்தில் ஒவ்வொரு வரியின் ஒரு பகுதி மட்டுமே இருக்கும், அதனால் முழு வாக்கியம் அதில் கிடைப்பது அரிது. வரி வரியாகப் படித்தால், ஒவ்வொரு பகுதிக்கும் தெளிவான பொருள் கிடைக்கும்.')}</p>
    </details>
  )
}

function ModeSwitch({ mode, setMode, noLines }) {
  const { t } = useLang()
  return (
    <div className="m-seg" role="radiogroup" aria-label={t('What to read', 'எதைப் படிப்பது')}>
      {MODES.map(m => (
        <button key={m.key} type="button" role="radio" aria-checked={mode === m.key}
          disabled={m.key === 'lines' && noLines} onClick={() => setMode(m.key)}>
          {t(...m.label)}
          {m.best && !noLines && <span className="m-seg-tag">{t('Best', 'சிறந்தது')}</span>}
        </button>
      ))}
    </div>
  )
}

function LineChips({ lines, picked, setPicked }) {
  const { t } = useLang()
  const all = lines.list.map(l => l.id)
  const toggle = id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id].sort((a, b) => a - b)))
  return (
    <div className="m-mode-body">
      <p className="m-howto">{t('Tap the lines on the photo, or their numbers here.', 'படத்தில் உள்ள வரிகளையோ, இங்கே உள்ள எண்களையோ தொடுங்கள்.')}</p>
      <div className="m-chips" role="group" aria-label={t('Lines on the photo', 'படத்தில் உள்ள வரிகள்')}>
        {lines.list.map(l => (
          <button key={l.id} type="button" className="m-chip" aria-pressed={picked.includes(l.id)} onClick={() => toggle(l.id)}
            aria-label={t(`Line ${l.id}`, `வரி ${l.id}`)}>{l.id}</button>
        ))}
      </div>
      <p className="m-count">
        <span>{t(`${picked.length} of ${all.length} chosen`, `${all.length} வரிகளில் ${picked.length} தேர்வு`)}</span>
        {picked.length < all.length && <button type="button" className="m-link" onClick={() => setPicked(all)}>{t('Select all', 'எல்லாம்')}</button>}
        {picked.length > 0 && <button type="button" className="m-link" onClick={() => setPicked([])}>{t('Clear', 'நீக்கு')}</button>}
      </p>
    </div>
  )
}

function Areas({ regions, setRegions, noLines }) {
  const { t } = useLang()
  return (
    <div className="m-mode-body">
      {noLines && <p className="m-warn"><Icon name="info" />{t('No lines were found on this photo. Mark the letters you want, or read the whole photo.', 'இந்தப் படத்தில் வரிகள் கிடைக்கவில்லை. வேண்டிய எழுத்துகளைக் குறியுங்கள், அல்லது முழுப் படத்தையும் படியுங்கள்.')}</p>}
      <p className="m-howto">{t(`Drag a box around the letters on the photo. Up to ${MAX_REGIONS} areas.`, `படத்தின் மேல் எழுத்துகளைச் சுற்றி ஒரு கட்டம் இழுங்கள். ${MAX_REGIONS} பகுதிகள் வரை.`)}</p>
      {regions.length > 0 && (
        <ul className="m-areas">
          {regions.map((_, i) => (
            <li key={i}>
              <span>{t(`Area ${i + 1}`, `பகுதி ${i + 1}`)}</span>
              <button type="button" className="m-link" onClick={() => setRegions(rs => rs.filter((__, k) => k !== i))}>{t('Remove', 'நீக்கு')}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Progress({ step, ahead = 0 }) {
  const { t } = useLang()
  const { s, frac, clock } = useProgress(step)
  return (
    <div className="m-progress">
      <p className="m-progress-meta">
        <span>{t(`Step ${s + 1} of ${PROCESS.length}`, `படி ${s + 1} / ${PROCESS.length}`)}</span>
        <span className="m-clock"><span className="m-hidden">{t('Time taken', 'ஆன நேரம்')} </span>{clock}</span>
      </p>
      <h2 className="m-title m-title--sm">{ahead > 0
        ? t(`Waiting for its turn: ${ahead} ahead`, `வரிசையில் காத்திருக்கிறது: முன்னால் ${ahead}`)
        : <>{t(...PROCESS[s].title)}…</>}</h2>
      <div className="m-meter" role="progressbar" aria-label={t('Progress', 'முன்னேற்றம்')} aria-valuemin={1} aria-valuemax={PROCESS.length}
        aria-valuenow={s + 1} aria-valuetext={t(`Step ${s + 1} of ${PROCESS.length}: ${PROCESS[s].title[0]}`, `படி ${s + 1} / ${PROCESS.length}: ${PROCESS[s].title[1]}`)}>
        <span style={{ transform: `scaleX(${frac.toFixed(4)})` }} />
      </div>
      <ol className="m-steps" role="status" aria-live="polite">
        {PROCESS.map((p, i) => {
          const state = i < s ? 'done' : i === s ? 'now' : 'next'
          return (
            <li key={p.title[0]} className={`is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
              <span className="m-steps-mark" aria-hidden="true">{state === 'done' ? <Icon name="check" /> : state === 'now' ? <Spinner /> : i + 1}</span>
              <span>{t(...p.title)}</span>
              <span className="m-hidden">{state === 'done' ? t('done', 'முடிந்தது') : state === 'now' ? t('in progress', 'நடக்கிறது') : t('next', 'அடுத்து')}</span>
            </li>
          )
        })}
      </ol>
      <p className="m-note">{t('It usually takes under a minute. You can close this page: the reading carries on, and is saved to your readings when it is ready.',
        'பொதுவாக ஒரு நிமிடத்துக்குள் முடியும். இந்தப் பக்கத்தை மூடலாம்: வாசிப்பு தொடரும், முடிந்ததும் உங்கள் முடிவுகளில் சேமிக்கப்படும்.')}</p>
    </div>
  )
}

function Result({ result, scope, onRetry, photo }) {
  const { t } = useLang()
  const [details, onSaved] = useResultDetails(result)
  const sheet = fromResult(result, { scope, photo, details })
  const tamil = result.carved || result.raw
  const modern = result.modern && result.modern !== result.carved ? result.modern : ''
  const byLine = result.lineBreakdown?.length
    ? result.lineBreakdown.map(l => ({ tamil: l.epigraphic_text, modern: l.modern_meaning, english: l.english_translation }))
    : (result.lines || []).map(l => ({ tamil: l.text }))
  const meaningEn = result.meaningEn || result.english
  return (
    <article className="m-result" aria-labelledby="m-result-title">
      <p className="m-result-scope"><span className="m-tick" aria-hidden="true"><Icon name="check" /></span>{t('Read', 'படித்தது')}: <strong>{scope}</strong></p>
      <h2 id="m-result-title" className="m-hidden">{t('Your reading', 'படித்த முடிவு')}</h2>
      <SavedNote result={result} details={details} onSaved={onSaved} look="m" />

      <section className="m-card">
        <header className="m-card-head"><h3>{t('Tamil, as read from the stone', 'கல்லில் உள்ளபடி')}</h3><CopyButton text={tamil} label={t('Copy', 'நகலெடு')} /></header>
        <Reveal text={tamil} className="m-ta-carved" lang="ta" />
        {modern && (
          <div className="m-card-sub">
            <header className="m-card-head"><h3>{t('In modern spelling', 'இன்றைய எழுத்தில்')}</h3><CopyButton text={modern} label={t('Copy', 'நகலெடு')} /></header>
            <p className="m-ta-modern" lang="ta">{modern}</p>
          </div>
        )}
      </section>

      {/* what it says, in Tamil and in English whatever the site's language */}
      <section className="m-card m-card--meaning" aria-labelledby="m-meaning-title">
        <h3 id="m-meaning-title" className="m-meaning-title">{t('Meaning', 'பொருள்')}</h3>
        {result.failed
          ? <NoTranslation result={result} onRetry={onRetry} look="m" />
          : <Bilingual ta={result.meaningTa} en={meaningEn} look="m" />}
      </section>

      <ReadingActions sheet={sheet} look="m" />

      <ContextNote result={result} />

      {(result.noteTa || result.noteEn || result.note) && (
        <section className="m-block">
          <h3 className="m-section-title">{t('About this inscription', 'இந்தக் கல்வெட்டைப் பற்றி')}</h3>
          <Bilingual ta={result.noteTa} en={result.noteEn || (result.noteTa ? '' : result.note)} look="m" quiet />
        </section>
      )}

      {byLine.length > 1 && (
        <section className="m-block">
          <h3 className="m-section-title">{t('Line by line', 'வரி வரியாக')}</h3>
          <ol className="m-bylines">
            {byLine.map((l, i) => (
              <li key={i}>
                <span className="m-bylines-n">{result.labels?.[i] ?? i + 1}</span>
                <div>
                  <p className="m-bylines-ta" lang="ta">{l.tamil}</p>
                  {l.modern && l.modern !== l.tamil && <p className="m-bylines-mod" lang="ta">{l.modern}</p>}
                  {l.english && <p className="m-bylines-en" lang="en">{l.english}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <p className="m-disclaimer"><Icon name="alert" />{t('A machine reading. Have it checked by an epigraphist before you cite it.',
        'இது மென்பொருள் தந்த முடிவு. மேற்கோள் காட்டும் முன் ஒரு கல்வெட்டு அறிஞரிடம் சரிபார்த்துக்கொள்ளுங்கள்.')}</p>
      <ReportReading result={result} look={REPORT_LOOK} />
    </article>
  )
}

export default function ReadTab({ reading, visible }) {
  const { t } = useLang()
  const { url, name, stage, step, ahead, result, error, busy, lines, resumed, keepPhoto, setKeepPhoto, choose, start, edit, clear, retryTranslation } = reading
  const phone = isPhoneOrTablet()
  const gallery = useRef(null)
  const camera = useRef(null)
  const [mode, setMode] = useState(null)
  const [picked, setPicked] = useState([])
  const [regions, setRegions] = useState([])
  const [read, setRead] = useState(null) // what the reading under way (or done) covers
  const [dragging, setDragging] = useState(false)
  const [guide, setGuide] = useState(false)  // the photo guide, before the camera
  const [asked, setAsked] = useState(false)  // the choice of what to read, shown for this photo

  // a new photo: nothing chosen yet
  useEffect(() => { setPicked([]); setRegions([]); setMode(null); setRead(null); setAsked(false) }, [url])
  const found = lines.status === 'done' || lines.status === 'error'
  const noLines = lines.status === 'error' || (lines.status === 'done' && lines.list.length === 0)
  // once the lines are found, start on the way that reads best
  useEffect(() => { if (stage === 'ready' && found && !mode) setMode(noLines ? 'whole' : 'lines') }, [stage, found, mode, noLines])
  const waking = useSlow(stage === 'ready' && !found)
  // each screen of the task starts at its top
  useEffect(() => { window.scrollTo(0, 0) }, [stage])

  const take = f => { if (f && f.type?.startsWith('image/')) choose(f) }
  const flow = stage !== 'empty'
  const back = () => (busy || stage === 'error' ? edit() : clear())
  useBackStep(flow && visible, back)

  const chosenLines = lines.list.filter(l => picked.includes(l.id))
  const canStart = found && (mode === 'whole' || (mode === 'lines' ? chosenLines.length > 0 : mode === 'regions' && regions.length > 0))
  const go = () => {
    if (!canStart) return
    setRead({ mode, picked, regions })
    start(mode === 'lines' ? { kind: 'lines', lines: chosenLines }
      : mode === 'regions' ? { kind: 'regions', regions: regions.map(r => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) })) }
        : { kind: 'whole' })
  }
  const scope = v => (v.mode === 'lines'
    ? t(v.picked.length === 1 ? `line ${v.picked[0]}` : `lines ${v.picked.join(', ')}`, v.picked.length === 1 ? `வரி ${v.picked[0]}` : `வரிகள் ${v.picked.join(', ')}`)
    : v.mode === 'regions'
      ? t(v.regions.length === 1 ? 'the area you marked' : `the ${v.regions.length} areas you marked`, v.regions.length === 1 ? 'நீங்கள் குறித்த பகுதி' : `நீங்கள் குறித்த ${v.regions.length} பகுதிகள்`)
      : t('the whole photo', 'முழுப் படம்'))
  const view = stage === 'ready' || !read ? { mode, picked, regions } : read
  // what a reading picked up after a reload covers (from its job), or the last one's
  const after = resumed || result
  const readScope = read || (after?.choice === 'lines' && after.labels?.length ? { mode: 'lines', picked: after.labels, regions: [] }
    : after?.choice === 'regions' ? { mode: 'regions', picked: [], regions: [{}] } : { mode: 'whole', picked: [], regions: [] })

  const inputs = (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={e => { take(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={gallery} type="file" accept={ACCEPT} hidden onChange={e => { take(e.target.files?.[0]); e.target.value = '' }} />
    </>
  )
  const openCamera = () => setGuide(true)
  // the camera must open within the visitor's own tap, so in Accept's click
  const acceptGuide = () => { setGuide(false); camera.current?.click() }
  const openGallery = () => gallery.current?.click()
  const drop = phone ? {} : {
    onDragOver: e => { e.preventDefault(); if (!busy) setDragging(true) },
    onDragLeave: e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false) },
    onDrop: e => { e.preventDefault(); setDragging(false); if (!busy) take(e.dataTransfer.files?.[0]) },
  }

  if (!flow) {
    return (
      <div className="m-pane" {...drop}>
        {inputs}
        <main id={visible ? 'm-main' : undefined} className="m-pane-main">
          <Start phone={phone} dragging={dragging} onCamera={openCamera} onGallery={openGallery} />
        </main>
        {guide && <PhotoGuide onAccept={acceptGuide} onClose={() => setGuide(false)} />}
      </div>
    )
  }

  const picture = (props = {}, kind = '') => (!url ? (
    <div className={`m-photo m-photo--away${kind ? ` m-photo--${kind}` : ''}`}>
      {result?.hasPhoto && result.readingId
        ? <SavedPhoto id={result.readingId} className="m-photo-kept" />
        : <p className="m-photo-away"><Icon name="image" />{t('The photo was sent before the page was reloaded, so it is not shown here.', 'பக்கம் மீண்டும் ஏற்றப்படும் முன்பே படம் அனுப்பப்பட்டது; அதனால் அது இங்கே காட்டப்படவில்லை.')}</p>}
    </div>
  ) : (
    <div className={`m-photo${kind ? ` m-photo--${kind}` : ''}`}>
      <Picture url={url} lines={lines} mode={view.mode} picked={view.picked} regions={view.regions}
        onToggle={id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id].sort((a, b) => a - b)))}
        onAddRegion={r => setRegions(rs => [...rs, r].slice(0, MAX_REGIONS))}
        onRemoveRegion={i => setRegions(rs => rs.filter((_, k) => k !== i))}
        live={false} busy={false} {...props} />
    </div>
  ))

  const title = busy ? t('Reading…', 'படிக்கிறது…')
    : stage === 'done' ? t('Your reading', 'படித்த முடிவு')
      : stage === 'error' ? t('Could not read', 'படிக்க முடியவில்லை')
        : t('Choose what to read', 'எதைப் படிப்பது')
  const where = busy ? null : stage === 'done' ? '3 / 3' : stage === 'ready' ? '2 / 3' : null

  return (
    <div className="m-pane m-flow" {...drop}>
      {inputs}
      <FlowBar title={title} onBack={back} icon={busy || stage === 'error' ? 'back' : 'close'} aside={where}
        backLabel={busy ? t('Stop reading', 'படிப்பதை நிறுத்து') : stage === 'error' ? t('Back to your choice', 'தேர்வுக்குத் திரும்பு') : t('Close this photo', 'இந்தப் படத்தை மூடு')} />

      <main id="m-main" className="m-flow-main">
        {stage === 'ready' && (
          <>
            {picture({ live: found && !!mode, scanning: !found })}
            <div className="m-photo-row">
              <span className="m-file">{name}</span>
              <span className="m-photo-actions">
                {phone && <button type="button" className="m-link" onClick={openCamera}>{t('Retake', 'மீண்டும் எடு')}</button>}
                <button type="button" className="m-link" onClick={openGallery}>{t('Change', 'மாற்று')}</button>
              </span>
            </div>

            {!found ? (
              <div className="m-wait" role="status">
                <Spinner />
                <span>
                  <strong>{t('Finding the lines on your photo…', 'படத்தில் உள்ள வரிகள் கண்டறியப்படுகின்றன…')}</strong>
                  {waking && <span>{t('The reading service is waking up after a quiet spell. The first photo can take up to a minute.', 'சிறிது நேரம் யாரும் பயன்படுத்தாததால் படிக்கும் சேவை தொடங்குகிறது. முதல் படத்துக்கு ஒரு நிமிடம் வரை ஆகலாம்.')}</span>}
                </span>
              </div>
            ) : (
              <>
                <ModeSwitch mode={mode} setMode={setMode} noLines={noLines} />
                {mode === 'lines' && <LineChips lines={lines} picked={picked} setPicked={setPicked} />}
                {mode === 'regions' && <Areas regions={regions} setRegions={setRegions} noLines={noLines} />}
                {mode === 'whole' && (
                  <div className="m-mode-body">
                    {noLines && <p className="m-warn"><Icon name="info" />{t('No lines were found on this photo, so it is read as a whole.', 'இந்தப் படத்தில் வரிகள் கிடைக்கவில்லை; அதனால் முழுப் படமும் படிக்கப்படும்.')}</p>}
                    <p className="m-howto">{t('Every line on the photo is read, from top to bottom. For the clearest meaning of one part, choose its lines instead.', 'படத்தில் உள்ள எல்லா வரிகளும் மேலிருந்து கீழாகப் படிக்கப்படும். ஒரு பகுதிக்குத் தெளிவான பொருள் வேண்டுமென்றால், அதன் வரிகளைத் தேர்வு செய்யுங்கள்.')}</p>
                  </div>
                )}
                <label className="m-keep">
                  <input type="checkbox" checked={keepPhoto} onChange={e => setKeepPhoto(e.target.checked)} />
                  <span>
                    <strong>{t('Keep a small copy of the photo', 'படத்தின் சிறு நகலை வைத்திரு')}</strong>
                    <span>{t('Only if you tick this. Kept with the reading in your account, without its location; delete it any time.', 'தேர்வு செய்தால் மட்டுமே. இடவிவரம் நீக்கப்பட்டு உங்கள் கணக்கில் முடிவுடன் வைக்கப்படும்; எப்போதும் நீக்கலாம்.')}</span>
                  </span>
                </label>
                {!noLines && <WhyLines />}
              </>
            )}
          </>
        )}

        {busy && (
          <>
            {picture({ busy: true, phase: Math.min(Math.max(step, 0), 2) })}
            <Progress step={step} ahead={ahead} />
          </>
        )}

        {stage === 'error' && (
          <>
            {picture()}
            <div className="m-error-card" role="alert">
              <Icon name="alert" />
              <p>{error}</p>
            </div>
          </>
        )}

        {stage === 'done' && result && (
          <>
            {picture({}, 'small')}
            <Result result={result} scope={scope(readScope)} onRetry={retryTranslation} photo={url} />
          </>
        )}
      </main>

      {stage === 'ready' && (
        <ActionBar note={found ? (canStart
          ? t(`Will read ${scope({ mode, picked, regions })}`, `${scope({ mode, picked, regions })} படிக்கப்படும்`)
          : mode === 'lines' ? t('Choose at least one line', 'குறைந்தது ஒரு வரியைத் தேர்வு செய்யுங்கள்') : t('Draw a box on the photo first', 'முதலில் படத்தில் ஒரு கட்டம் வரையுங்கள்')) : null}>
          <button type="button" className="m-btn m-btn--primary m-btn--grow" disabled={!canStart} onClick={go}>{t('Start reading', 'படிக்கத் தொடங்கு')}</button>
        </ActionBar>
      )}
      {busy && (
        <ActionBar>
          <button type="button" className="m-btn m-btn--grow" onClick={edit}>{t('Stop reading', 'படிப்பதை நிறுத்து')}</button>
        </ActionBar>
      )}
      {stage === 'error' && (
        <ActionBar>
          <button type="button" className="m-btn m-btn--primary m-btn--grow" onClick={edit}>{t('Back to your choice', 'தேர்வுக்குத் திரும்பு')}</button>
          <button type="button" className="m-btn m-btn--grow" onClick={openGallery}>{t('Another photo', 'வேறு படம்')}</button>
        </ActionBar>
      )}
      {stage === 'done' && result && (
        <ActionBar>
          <button type="button" className="m-btn m-btn--primary m-btn--grow" onClick={edit}>{t('Read another part', 'வேறு பகுதி')}</button>
          <button type="button" className="m-btn m-btn--grow" onClick={phone ? openCamera : openGallery}>{t('New photo', 'புதிய படம்')}</button>
        </ActionBar>
      )}
      {stage === 'ready' && found && !asked && !guide && (
        <ModeSheet mode={mode} lines={lines} noLines={noLines}
          onPick={k => { setMode(k); setAsked(true) }} onClose={() => setAsked(true)} />
      )}
      {guide && <PhotoGuide onAccept={acceptGuide} onClose={() => setGuide(false)} />}
    </div>
  )
}
