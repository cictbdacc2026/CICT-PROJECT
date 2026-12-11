import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../i18n'
import { useDialogFocus } from '../../reading/Camera'
import '../../theme/workspace.css'
import '../../theme/admin.css'

// The parts every administrators' page is made of, in the reader workspace's
// stone: the page with its head, figures at a glance, a search box, a
// filter, a confirmation dialog and a short note after an action.

export function AdminPage({ title, lede, actions, children, wide = false, steps }) {
  const { t } = useLang()
  return (
    <div className={`wsp adm${wide ? ' adm--wide' : ''}`}>
      <header className="wsp-head adm-head">
        <div className="wsp-titles">
          <p className="wsp-kicker">{t('Administration', 'நிர்வாகம்')}</p>
          <h1>{title}</h1>
          {lede && <p className="adm-lede">{lede}</p>}
        </div>
        {steps}
        {actions && <div className="adm-head-actions">{actions}</div>}
      </header>
      {children}
    </div>
  )
}

export function Stats({ items }) {
  return (
    <dl className="adm-stats">
      {items.map(s => (
        <div key={s.label} className={`adm-stat${s.tone ? ` is-${s.tone}` : ''}`}>
          <dt>{s.label}</dt>
          <dd>{s.value}</dd>
          {s.sub && <dd className="adm-stat-sub">{s.sub}</dd>}
        </div>
      ))}
    </dl>
  )
}

export function SearchBox({ value, onChange, label, placeholder }) {
  return (
    <label className="adm-search">
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="5.5" /><path d="M12.6 12.6L17 17" /></svg>
      <span className="visually-hidden">{label}</span>
      <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" spellCheck={false} />
    </label>
  )
}

// a row of choices of which one is on
export function Segmented({ label, value, onChange, options }) {
  return (
    <div className="adm-seg" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}{o.count !== undefined && <span className="adm-seg-n">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

const CloseIcon = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>

// A dialog in the workspace's style; `busy` holds it open while it works.
export function Dialog({ title, status, statusTone = 'ok', onClose, busy = false, className = '', children }) {
  const { t } = useLang()
  const box = useRef(null)
  const close = () => { if (!busy) onClose() }
  useDialogFocus(box, close)
  useEffect(() => {
    const el = box.current
    const first = el?.querySelector('[data-autofocus]') || el?.querySelector('input, select, button:not(.wsp-dialog-x)')
    first?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="wsp-dialog-layer" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <div ref={box} className={`wsp-dialog ${className}`} role="dialog" aria-modal="true" aria-labelledby="adm-dialog-title">
        <header className="wsp-dialog-head">
          {status && <p className="wsp-dialog-status"><span aria-hidden="true" className={statusTone === 'warn' ? 'is-warn' : statusTone === 'tip' ? 'is-tip' : undefined} />{status}</p>}
          <h2 id="adm-dialog-title">{title}</h2>
          <button type="button" className="wsp-dialog-x" onClick={close} disabled={busy} aria-label={t('Close', 'மூடு')}><CloseIcon /></button>
        </header>
        {children}
      </div>
    </div>
  )
}

// Asks before something that cannot be undone or that changes someone's access.
export function ConfirmDialog({ title, status, children, confirmLabel, danger = false, onConfirm, onClose }) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const go = async () => {
    setBusy(true); setError(null)
    try { await onConfirm(); onClose() } catch (e) { setError(e?.message || String(e)); setBusy(false) }
  }
  return (
    <Dialog title={title} status={status} statusTone={danger ? 'warn' : 'tip'} onClose={onClose} busy={busy} className="adm-confirm">
      <div className="adm-confirm-body">{children}</div>
      {error && <p className="adm-form-error" role="alert" style={{ marginTop: '1rem' }}>{error}</p>}
      <div className="adm-dialog-actions">
        <button type="button" className="wsp-btn" onClick={onClose} disabled={busy}>{t('Cancel', 'ரத்து செய்')}</button>
        <button type="button" data-autofocus className={`wsp-btn ${danger ? 'wsp-btn--danger is-solid' : 'wsp-btn--primary'}`} onClick={go} disabled={busy}>
          {busy && <span className="wsp-spin" aria-hidden="true" style={{ width: '0.9rem', height: '0.9rem', borderColor: 'rgba(255,248,236,0.35)', borderTopColor: '#fff8ec' }} />}
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  )
}

// A short note after an action, at the corner of the screen.
export function useToast() {
  const [toast, setToast] = useState(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const show = (msg, ok = true) => {
    clearTimeout(timer.current)
    setToast({ msg, ok, key: Date.now() })
    timer.current = setTimeout(() => setToast(null), ok ? 4000 : 6000)
  }
  const el = (
    <div className="adm-toast-zone" role="status" aria-live="polite">
      {toast && <div key={toast.key} className={`adm-toast${toast.ok ? '' : ' is-error'}`}>{toast.msg}</div>}
    </div>
  )
  return [el, show]
}

export const fmtDate = (iso, lang, withTime = false) => {
  if (!iso) return null
  try {
    return new Date(iso).toLocaleString(lang === 'ta' ? 'ta-IN' : 'en-GB', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' })
  } catch { return iso }
}
