import { useEffect, useRef, useState } from 'react'
import { useLang } from '../i18n'

// Taking a photo of an inscription. First a short guide, how to photograph
// the stone, then, once the visitor accepts it, the camera itself: the
// device's own camera app on phones and tablets (sharper, and the permission
// is the system's), the live view here elsewhere, or the file picker where
// there is no camera to stream. Shared by the reader's workspace and the
// administrators' workstation.

// Locks the workspace page under a dialog and keeps focus inside it.
export function useDialogFocus(box, onEscape, deps = []) {
  const esc = useRef(onEscape)
  esc.current = onEscape
  useEffect(() => {
    const el = box.current
    const before = document.activeElement
    const scroller = el?.closest('.tj-ws-scroll')
    if (scroller) { scroller.style.overflow = 'hidden'; scroller.dataset.locked = '1' }
    const key = e => {
      if (e.key === 'Escape' && esc.current) { e.preventDefault(); esc.current() }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

const touchFirst = () => !!window.matchMedia?.('(pointer: coarse)').matches
const canStream = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false
// what opening the camera will do on this device
const cameraKind = () => (!touchFirst() && canStream() ? 'live' : touchFirst() ? 'phone' : 'file')

export function CameraIcon() {
  return (
    <svg className="wsp-btn-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M2.5 6.5A1.5 1.5 0 0 1 4 5h2.2l1.3-1.8h5L13.8 5H16a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5z" />
      <circle cx="10" cy="10.5" r="3" />
    </svg>
  )
}

const CloseIcon = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>

const GUIDE_TIPS = [
  {
    icon: <><rect x="4" y="5" width="16" height="14" rx="1.5" /><path d="M12 9v6M9 12h6" /></>,
    title: ['Straight on', 'நேராக எடுங்கள்'],
    text: ['Face the stone squarely and hold the camera level, not tilted up or to one side.',
      'கல்லுக்கு நேர் எதிரே நின்று, கேமராவை மேலோ பக்கவாட்டிலோ சாய்க்காமல் நேராகப் பிடியுங்கள்.'],
  },
  {
    icon: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><path d="M8 10h8M8 14h6" /></>,
    title: ['Fill the frame', 'சட்டம் நிறைய'],
    text: ['Come close, so the letters fill the picture with a little stone round the edge.',
      'எழுத்துகள் படம் முழுவதும் வரும் அளவுக்கு அருகில் செல்லுங்கள்; ஓரங்களில் சிறிது கல் தெரியட்டும்.'],
  },
  {
    icon: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></>,
    title: ['Soft side light', 'பக்க வெளிச்சம்'],
    text: ['Daylight from one side shows the carving best. Turn the flash off and keep your shadow off the letters.',
      'ஒரு பக்கத்திலிருந்து வரும் பகல் வெளிச்சத்தில் செதுக்கல் நன்றாகத் தெரியும். ஃபிளாஷை அணைத்து, உங்கள் நிழல் எழுத்துகளில் விழாமல் பாருங்கள்.'],
  },
  {
    icon: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2.5" /><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" /></>,
    title: ['Hold still', 'அசையாமல் பிடியுங்கள்'],
    text: ['Keep the camera steady and wait for the letters to come sharp before you take the photo.',
      'கேமராவை அசையாமல் வைத்து, எழுத்துகள் தெளிவாகும் வரை காத்திருந்து பிறகு படம் எடுங்கள்.'],
  },
]

// A good photo, drawn: the stone square on, its lines of letters filling the
// frame, the daylight coming from one side.
function GoodShot() {
  const rows = [44, 62, 80, 98, 116]
  return (
    <svg className="wsp-guide-art" viewBox="0 0 240 170" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="wsp-guide-light" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff6e2" stopOpacity="0.75" />
          <stop offset="0.65" stopColor="#fff6e2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect className="stone" x="34" y="26" width="172" height="118" rx="5" />
      <rect x="34" y="26" width="172" height="118" rx="5" fill="url(#wsp-guide-light)" />
      {rows.map((y, i) => (
        <path key={y} className="letters" d={`M50 ${y}h${130 - (i % 3) * 14}`} strokeDasharray={['9 5 4 5 12 6', '5 4 10 5 7 6', '11 6 6 4 8 5'][i % 3]} />
      ))}
      <g className="frame">
        <path d="M22 40V16h24M194 16h24v24M218 130v24h-24M46 154H22v-24" />
      </g>
      <g className="sun">
        <circle cx="9" cy="85" r="5.5" />
        <path d="M19 78l7-3M20 85h7M19 92l7 3" />
      </g>
    </svg>
  )
}

// The guide: what makes a good photo, then Open camera.
function CameraGuide({ onAccept, onClose }) {
  const { t } = useLang()
  const box = useRef(null)
  const kind = cameraKind()
  useDialogFocus(box, onClose)
  useEffect(() => { box.current?.querySelector('.wsp-guide-go')?.focus({ preventScroll: true }) }, [])
  const note = {
    live: t('Your browser will ask to use the camera. Choose Allow to see the live view.',
      'கேமராவைப் பயன்படுத்த உலாவி அனுமதி கேட்கும். நேரடிக் காட்சியைப் பார்க்க “Allow” (அனுமதி) என்பதைத் தேர்வு செய்யுங்கள்.'),
    phone: t('Your phone’s camera will open. Take the photo there and confirm it, and it comes straight back here.',
      'உங்கள் போனின் கேமரா திறக்கும். அங்கே படம் எடுத்து உறுதி செய்தால், அது நேராக இங்கே வந்துவிடும்.'),
    file: t('This browser cannot show a camera here, so your device will offer its photos and camera instead.',
      'இந்த உலாவியில் கேமராவை இங்கே காட்ட முடியாது; அதனால் உங்கள் சாதனம் அதன் படங்களையும் கேமராவையும் காட்டும்.'),
  }[kind]
  return (
    <div className="wsp-dialog-layer" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} className="wsp-dialog wsp-guide" role="dialog" aria-modal="true" aria-labelledby="wsp-guide-title" aria-describedby="wsp-guide-note">
        <header className="wsp-dialog-head">
          <p className="wsp-dialog-status"><span aria-hidden="true" className="is-tip" />{t('Before you take the photo', 'படம் எடுக்கும் முன்')}</p>
          <h2 id="wsp-guide-title">{t('How to photograph an inscription', 'கல்வெட்டை எப்படிப் படம் எடுப்பது')}</h2>
          <button type="button" className="wsp-dialog-x" onClick={onClose} aria-label={t('Close', 'மூடு')}><CloseIcon /></button>
        </header>

        <div className="wsp-guide-body">
          <figure className="wsp-guide-figure">
            <GoodShot />
            <figcaption>{t('Square on, close, lit from the side.', 'நேராக, அருகில், பக்க வெளிச்சத்தில்.')}</figcaption>
          </figure>
          <ol className="wsp-guide-tips">
            {GUIDE_TIPS.map(tip => (
              <li key={tip.title[0]}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{tip.icon}</svg>
                <div>
                  <strong>{t(...tip.title)}</strong>
                  <span>{t(...tip.text)}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p id="wsp-guide-note" className="wsp-guide-note">
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5" /><path d="M10 9v4.5M10 6.4v.1" /></svg>
          {note}
        </p>

        <div className="wsp-guide-actions">
          <button type="button" className="wsp-btn" onClick={onClose}>{t('Cancel', 'ரத்து செய்')}</button>
          <button type="button" className="wsp-btn wsp-btn--primary wsp-guide-go" onClick={onAccept}>
            <CameraIcon />{kind === 'file' ? t('Got it, continue', 'சரி, தொடரவும்') : t('Got it, open camera', 'சரி, கேமராவைத் திற')}
          </button>
        </div>
      </div>
    </div>
  )
}

// Taking the photo here: the live camera, a frame to aim with, one button.
function CameraDialog({ onShot, onClose, onUseFile }) {
  const { t } = useLang()
  const box = useRef(null)
  const video = useRef(null)
  const [state, setState] = useState('starting') // starting | live | denied | none | error
  const [facing, setFacing] = useState('environment')
  const [cams, setCams] = useState(0)
  const [flash, setFlash] = useState(false)
  useDialogFocus(box, onClose)

  useEffect(() => {
    let stream = null, alive = true
    setState('starting')
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false })
      .then(s => {
        if (!alive) { s.getTracks().forEach(tr => tr.stop()); return }
        stream = s
        const v = video.current
        if (v) { v.srcObject = s; v.play().catch(() => {}) }
        setState('live')
        navigator.mediaDevices.enumerateDevices?.().then(list => { if (alive) setCams(list.filter(d => d.kind === 'videoinput').length) }).catch(() => {})
      })
      .catch(e => {
        if (!alive) return
        setState(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied'
          : e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError' ? 'none' : 'error')
      })
    return () => { alive = false; stream?.getTracks().forEach(tr => tr.stop()) }
  }, [facing])
  useEffect(() => { if (state === 'live') box.current?.querySelector('.wsp-shutter')?.focus({ preventScroll: true }) }, [state])

  const shoot = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    setFlash(true)
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')
    c.toBlob(b => { if (b) onShot(new File([b], `camera-${stamp}.jpg`, { type: 'image/jpeg' })) }, 'image/jpeg', 0.92)
  }

  const problem = {
    denied: t('The camera is blocked for this site. Allow it in your browser’s address bar or settings, then try again, or choose a photo from your device.',
      'இந்தத் தளத்துக்குக் கேமரா அனுமதி மறுக்கப்பட்டுள்ளது. உலாவியின் முகவரிப் பட்டியில் அல்லது அமைப்புகளில் அனுமதி தந்து மீண்டும் முயலுங்கள், அல்லது சாதனத்திலிருந்து ஒரு படத்தைத் தேர்வு செய்யுங்கள்.'),
    none: t('No camera was found on this device. Choose a photo from your device instead.', 'இந்தச் சாதனத்தில் கேமரா இல்லை. சாதனத்திலிருந்து ஒரு படத்தைத் தேர்வு செய்யுங்கள்.'),
    error: t('The camera could not be started. Close other apps that use it and try again, or choose a photo from your device.',
      'கேமராவைத் தொடங்க முடியவில்லை. அதைப் பயன்படுத்தும் மற்ற செயலிகளை மூடிவிட்டு மீண்டும் முயலுங்கள், அல்லது சாதனத்திலிருந்து ஒரு படத்தைத் தேர்வு செய்யுங்கள்.'),
  }[state]

  return (
    <div className="wsp-dialog-layer" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} className="wsp-dialog wsp-cam" role="dialog" aria-modal="true" aria-labelledby="wsp-cam-title">
        <header className="wsp-dialog-head">
          <p className="wsp-dialog-status"><span aria-hidden="true" className={state === 'live' ? 'is-live' : undefined} />
            {state === 'live' ? t('Camera on', 'கேமரா இயங்குகிறது') : state === 'starting' ? t('Starting the camera…', 'கேமரா தொடங்குகிறது…') : t('Camera off', 'கேமரா இயங்கவில்லை')}
          </p>
          <h2 id="wsp-cam-title">{t('Take a photo of the inscription', 'கல்வெட்டைப் படம் எடுங்கள்')}</h2>
          <button type="button" className="wsp-dialog-x" onClick={onClose} aria-label={t('Close', 'மூடு')}><CloseIcon /></button>
        </header>

        <div className={`wsp-cam-view is-${state}${flash ? ' is-flash' : ''}`} onAnimationEnd={() => setFlash(false)}>
          <video ref={video} playsInline muted aria-label={t('Camera preview', 'கேமரா முன்னோட்டம்')} />
          {state === 'live' && <span className="wsp-cam-frame" aria-hidden="true"><i /><i /><i /><i /></span>}
          {state === 'starting' && <span className="wsp-spin wsp-cam-spin" aria-hidden="true" />}
          {problem && <p className="wsp-cam-problem" role="alert">{problem}</p>}
        </div>

        <div className="wsp-cam-bar">
          <p className="wsp-cam-tip">{t('Hold the camera straight on to the stone, with the letters filling the frame.', 'கேமராவைக் கல்லுக்கு நேராகப் பிடித்து, எழுத்துகள் சட்டம் முழுவதும் வரும்படி எடுங்கள்.')}</p>
          <div className="wsp-cam-actions">
            {cams > 1 && state === 'live' && (
              <button type="button" className="wsp-btn" onClick={() => setFacing(f => (f === 'environment' ? 'user' : 'environment'))}>
                {t('Switch camera', 'கேமராவை மாற்று')}
              </button>
            )}
            <button type="button" className="wsp-btn" onClick={onUseFile}>{t('Choose a file instead', 'கோப்பைத் தேர்வு செய்')}</button>
            <button type="button" className="wsp-btn wsp-btn--primary wsp-shutter" onClick={shoot} disabled={state !== 'live'}>
              <span className="wsp-shutter-dot" aria-hidden="true" />{t('Take photo', 'படம் எடு')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// The camera for one page: `open()` shows the guide; accepting it opens the
// camera; a photo taken comes back through `onFile`. Render `ui` inside the
// page's .wsp element (the dialogs take their colours from it).
export function useCamera(onFile, onUseFile) {
  const [step, setStep] = useState(null) // null | guide | live
  const shot = useRef(null)
  const close = () => setStep(null)
  // the file input must be clicked within the visitor's own tap, so this runs
  // in Accept's click, not after a render
  const accept = () => {
    if (cameraKind() === 'live') setStep('live')
    else { setStep(null); shot.current?.click() }
  }
  const ui = (
    <>
      <input ref={shot} type="file" accept="image/*" capture="environment" hidden
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
      {step === 'guide' && <CameraGuide onAccept={accept} onClose={close} />}
      {step === 'live' && (
        <CameraDialog onShot={f => { setStep(null); onFile(f) }} onClose={close} onUseFile={() => { setStep(null); onUseFile?.() }} />
      )}
    </>
  )
  return { open: () => setStep('guide'), active: step !== null, ui }
}
