import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../i18n'
import { ChangePassword, DeleteAccount, DownloadData, LegalLinks, SignOutEverywhere, TwoStep, useSession } from './AccountParts'
import '../theme/workspace.css'
import '../theme/account.css'

// The temple site's account panel, opened from the visitor's name in the
// header: a dialog in the workspace's stone, with the account's tasks down
// one side and the chosen one beside them (stacked on a narrow window).

const DESK = {
  form: 'acct-form', field: 'acct-field', hint: 'acct-hint', error: 'acct-error', ok: 'acct-ok', lede: 'acct-lede',
  actions: 'acct-actions', btn: 'wsp-btn', primary: 'wsp-btn wsp-btn--primary', danger: 'wsp-btn acct-btn-danger',
  dangerQuiet: 'wsp-btn acct-btn-danger-quiet', dangerBox: 'acct-danger-box',
  pw: 'acct-pw', pwShow: 'acct-pw-show', codes: 'acct-codes', steps: 'acct-steps', qrRow: 'acct-qr-row', qr: 'acct-qr',
  secret: 'acct-secret', link: 'acct-link', codeInput: 'acct-code',
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

export default function AccountDialog({ onClose }) {
  const { t } = useLang()
  const session = useSession()
  const user = session?.user
  const admin = user?.role === 'admin'
  const ids = useId()
  const box = useRef(null)
  const [tab, setTab] = useState('password')
  const tabs = [
    ['password', t('Password', 'கடவுச்சொல்')],
    ['twostep', t('Two-step sign-in', 'இரண்டு-படி உள்நுழைவு')],
    ['data', t('Your data', 'உங்கள் தரவு')],
    ['delete', t('Delete account', 'கணக்கை நீக்கு')],
  ]

  const close = useRef(onClose)
  close.current = onClose
  // the account went (signed out, deleted): the panel goes with it
  useEffect(() => { if (!user) close.current() }, [user])

  // keyboard: Escape closes; Tab stays inside; focus returns to the opener
  useEffect(() => {
    const before = document.activeElement
    const el = box.current
    el?.querySelector('[aria-current="true"]')?.focus({ preventScroll: true })
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return }
      if (e.key !== 'Tab' || !el) return
      const items = [...el.querySelectorAll(FOCUSABLE)].filter(x => x.offsetParent !== null)
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', key)
    const html = document.documentElement
    html.classList.add('acct-open')
    return () => {
      document.removeEventListener('keydown', key)
      html.classList.remove('acct-open')
      before?.focus?.({ preventScroll: true })
    }
  }, [])

  if (!user) return null
  const panelTitle = tabs.find(([k]) => k === tab)?.[1]
  // data-lenis-prevent: the temple walk's smooth scrolling leaves the dialog
  // alone, so a wheel or swipe scrolls the panel, never the walk behind it
  return createPortal(
    <div className="wsp acct-root" data-lenis-prevent>
      <div className="wsp-dialog-layer acct-layer" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
        <div ref={box} className="wsp-dialog acct-dialog" role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
          <header className="wsp-dialog-head acct-head">
            <p className="wsp-dialog-status"><span aria-hidden="true" />{user.email}</p>
            <h2 id={`${ids}-title`}>{t('Your account', 'உங்கள் கணக்கு')}</h2>
            <button type="button" className="wsp-dialog-x" onClick={onClose} aria-label={t('Close', 'மூடு')}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
            </button>
          </header>

          <div className="acct-body">
            <nav className="acct-nav" aria-label={t('Account settings', 'கணக்கு அமைப்புகள்')}>
              <p className="acct-who"><strong>{user.name}</strong><span>{admin ? t('Administrator', 'நிர்வாகி') : t('Reader', 'வாசகர்')}</span></p>
              <ul>
                {tabs.map(([key, label]) => (
                  <li key={key}>
                    <button type="button" aria-current={tab === key ? 'true' : undefined} aria-controls={`${ids}-panel`}
                      className={key === 'delete' ? 'is-danger' : undefined} onClick={() => setTab(key)}>{label}</button>
                  </li>
                ))}
              </ul>
            </nav>

            <section id={`${ids}-panel`} className="acct-panel" aria-labelledby={`${ids}-panel-title`}>
              <h3 id={`${ids}-panel-title`}>{panelTitle}</h3>
              {tab === 'password' && <ChangePassword look={DESK} />}
              {tab === 'twostep' && <TwoStep look={DESK} />}
              {tab === 'data' && (
                <>
                  <DownloadData look={DESK} />
                  <hr className="acct-rule" />
                  <h3 className="acct-sub">{t('Sign out everywhere', 'எல்லா இடங்களிலிருந்தும் வெளியேறு')}</h3>
                  <SignOutEverywhere look={DESK} />
                </>
              )}
              {tab === 'delete' && <DeleteAccount look={DESK} />}
            </section>
          </div>

          <LegalLinks className="acct-legal" linkClass="acct-link" />
        </div>
      </div>
    </div>,
    document.body,
  )
}
