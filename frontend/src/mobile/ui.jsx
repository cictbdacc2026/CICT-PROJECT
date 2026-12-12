import { useEffect, useRef } from 'react'
import { useLang } from '../i18n'
import { SITE } from '../site'
import { useBackStep } from './back'

// Small pieces shared by the simple site's screens.

const PATHS = {
  camera: <><path d="M3.5 8A1.5 1.5 0 0 1 5 6.5h2.4L9 4.5h6l1.6 2H19A1.5 1.5 0 0 1 20.5 8v9.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" /><circle cx="12" cy="12.5" r="3.6" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="1.5" /><circle cx="9" cy="9.5" r="1.6" /><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4" /></>,
  read: <><path d="M4 5.5h6.5a2 2 0 0 1 1.5.7 2 2 0 0 1 1.5-.7H20v13h-6.5a2 2 0 0 0-1.5.7 2 2 0 0 0-1.5-.7H4z" /><path d="M12 6.2v13.2" /></>,
  list: <><path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11" /><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" strokeWidth="2.6" /></>,
  user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 19.5c1.3-3.3 4.1-5 7.5-5s6.2 1.7 7.5 5" /></>,
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  check: <path d="M5.5 12.5l4 4 9-9.5" />,
  share: <><path d="M12 3.8v11M8 7.6l4-3.8 4 3.8" /><path d="M7 10.5H6A1.5 1.5 0 0 0 4.5 12v6.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5h-1" /></>,
  chevron: <path d="M6.5 9.5 12 15l5.5-5.5" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.1" /></>,
  alert: <><path d="M12 4 21 19.5H3z" /><path d="M12 10v4.5M12 17v.1" /></>,
  out: <><path d="M10 4.5H5.5v15H10" /><path d="M15 8l4 4-4 4M19 12H9.5" /></>,
  phone: <path d="M6.5 4h3l1.5 4-2 1.3a10 10 0 0 0 5.7 5.7L16 13l4 1.5v3A2 2 0 0 1 18 19.5 15 15 0 0 1 4.5 6 2 2 0 0 1 6.5 4z" />,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="1.5" /><path d="m4 6.5 8 6.5 8-6.5" /></>,
  link: <><path d="M14 4.5h5.5V10M19.5 4.5 11 13" /><path d="M17 13.5v4.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5H11" /></>,
  install: <><path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5" /><path d="M5 17.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1.5" /></>,
  light: <><circle cx="12" cy="12" r="3.8" /><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6" /></>,
  level: <><rect x="4" y="5" width="16" height="14" rx="1.5" /><path d="M12 9v6M9 12h6" /></>,
  frame: <><path d="M4 8.5V4h4.5M15.5 4H20v4.5M20 15.5V20h-4.5M8.5 20H4v-4.5" /><path d="M8 10h8M8 14h5.5" /></>,
  still: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2.4" /></>,
}

export function Icon({ name, className = 'm-icon' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{PATHS[name]}</svg>
  )
}

// English | தமிழ், as two buttons: the language each is in is its own label.
export function LangToggle({ className = '' }) {
  const { lang, setLang, t } = useLang()
  return (
    <div className={`m-lang ${className}`} role="group" aria-label={t('Language', 'மொழி')}>
      <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
      <button type="button" lang="ta" aria-pressed={lang === 'ta'} onClick={() => setLang('ta')}>தமிழ்</button>
    </div>
  )
}

// The institution's emblem and the system's name.
export function Brand() {
  const { t } = useLang()
  return (
    <div className="m-brand">
      <img className="m-brand-mark" src={`${import.meta.env.BASE_URL}images/cict-emblem.webp`} alt="" width="96" height="96" decoding="async" />
      <span className="m-brand-text">
        <span className="m-brand-short">{SITE.short}</span>
        <span className="m-brand-name">{t(SITE.portal.en, 'கல்வெட்டு வாசிப்பு')}</span>
      </span>
    </div>
  )
}

export function TopBar({ children }) {
  return (
    <header className="m-topbar">
      <Brand />
      <div className="m-topbar-end">{children}<LangToggle /></div>
    </header>
  )
}

// A task's own bar: a way back, its title, and where it is.
export function FlowBar({ title, onBack, backLabel, icon = 'back', aside }) {
  return (
    <header className="m-flowbar">
      <button type="button" className="m-icon-btn" onClick={onBack} aria-label={backLabel}>
        <Icon name={icon} />
      </button>
      <h1 className="m-flowbar-title">{title}</h1>
      {aside ? <span className="m-flowbar-aside">{aside}</span> : <span className="m-flowbar-pad" aria-hidden="true" />}
    </header>
  )
}

// The bar at the screen's foot that holds the next step, in reach of the thumb.
export function ActionBar({ children, note }) {
  return (
    <div className="m-actionbar">
      {note && <p className="m-actionbar-note" aria-live="polite">{note}</p>}
      <div className="m-actionbar-row">{children}</div>
    </div>
  )
}

export function Spinner({ label }) {
  return <span className="m-spin" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'} />
}

// A sheet that rises from the foot of the screen over the task, for a short
// word before a step (how to photograph a stone) or a choice after one (what
// to read). The page under it stays still; focus stays inside it and goes
// back where it was when it closes. Back, Escape, the cross and a tap on the
// shade close it, except where `onClose` is left out: then a choice is needed.
// `focus` is a selector for what takes focus first.
export function Sheet({ title, eyebrow, eyebrowTone, onClose, focus, children, foot, labelId }) {
  const { t } = useLang()
  const box = useRef(null)
  const close = useRef(onClose)
  close.current = onClose
  useBackStep(!!onClose, () => close.current?.())
  useEffect(() => {
    const el = box.current
    const before = document.activeElement
    const root = document.documentElement
    const was = root.style.overflow
    root.style.overflow = 'hidden'
    ;(el?.querySelector(focus || 'button') || el)?.focus({ preventScroll: true })
    const key = e => {
      if (e.key === 'Escape' && close.current) { e.preventDefault(); close.current() }
      if (e.key !== 'Tab' || !el) return
      const items = [...el.querySelectorAll('button:not(:disabled), summary, input:not(:disabled)')]
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      root.style.overflow = was
      before?.focus?.({ preventScroll: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="m-sheet-layer" onClick={e => { if (e.target === e.currentTarget) close.current?.() }}>
      <div ref={box} className="m-sheet" role="dialog" aria-modal="true" aria-labelledby={labelId} tabIndex={-1}>
        <span className="m-sheet-grip" aria-hidden="true" />
        <header className="m-sheet-head">
          <div>
            {eyebrow && <p className={`m-sheet-eyebrow${eyebrowTone ? ` is-${eyebrowTone}` : ''}`}><span aria-hidden="true" />{eyebrow}</p>}
            <h2 id={labelId} className="m-sheet-title">{title}</h2>
          </div>
          {onClose && (
            <button type="button" className="m-icon-btn m-sheet-x" onClick={onClose} aria-label={t('Close', 'மூடு')}><Icon name="close" /></button>
          )}
        </header>
        <div className="m-sheet-body">{children}</div>
        {foot && <div className="m-sheet-foot">{foot}</div>}
      </div>
    </div>
  )
}
