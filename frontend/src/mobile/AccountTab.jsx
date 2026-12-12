import { useEffect, useState } from 'react'
import { useLang } from '../i18n'
import { SITE } from '../site'
import { ChangePassword, DeleteAccount, DownloadData, LEGAL, SignOutEverywhere, TwoStep, withoutPassword } from '../account/AccountParts'
import { Icon, LangToggle } from './ui'

// the account forms (account/AccountParts.jsx) in the phone site's style
const PHONE = {
  form: 'm-acct-form', field: 'm-field', hint: 'm-field-hint', error: 'm-acct-error', ok: 'm-acct-ok', lede: 'm-small',
  actions: 'm-acct-actions', btn: 'm-btn m-btn--grow', primary: 'm-btn m-btn--primary m-btn--grow',
  danger: 'm-btn m-btn--danger-solid m-btn--grow', dangerQuiet: 'm-btn m-btn--danger m-btn--block', dangerBox: 'm-acct-danger',
  pw: 'm-pw', pwShow: 'm-pw-show', codes: 'm-acct-codes', steps: 'm-acct-steps', qrRow: 'm-acct-qr-row', qr: 'm-acct-qr',
  secret: 'm-acct-secret', link: 'm-link', codeInput: 'm-acct-code',
}

// The visitor's account, the language, putting the site on the home screen,
// and the Institute's own details.

// Chrome and Edge offer to install the site; Safari on an iPhone or iPad does it
// from its Share menu. Already installed (opened from the home screen): nothing.
let deferred = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e })
}
function useInstall() {
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true)
  const ios = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
  const [prompt, setPrompt] = useState(() => deferred)
  const [done, setDone] = useState(false)
  useEffect(() => {
    const on = e => { e.preventDefault(); deferred = e; setPrompt(e) }
    const installed = () => { deferred = null; setPrompt(null); setDone(true) }
    window.addEventListener('beforeinstallprompt', on)
    window.addEventListener('appinstalled', installed)
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', installed) }
  }, [])
  if (standalone || done) return null
  if (prompt) return { kind: 'prompt', run: () => prompt.prompt().then(() => prompt.userChoice).then(c => { if (c?.outcome === 'accepted') setDone(true); deferred = null; setPrompt(null) }).catch(() => {}) }
  if (ios) return { kind: 'ios' }
  return null
}

export default function AccountTab({ session, onSignOut }) {
  const { t } = useLang()
  const install = useInstall()
  const user = session.user
  const tips = [
    ['level', t('Straight on', 'நேராக எடுங்கள்'), t('Face the stone squarely and hold the phone level, not tilted up or to one side.', 'கல்லுக்கு நேர் எதிரே நின்று, கைபேசியை மேலோ பக்கவாட்டிலோ சாய்க்காமல் பிடியுங்கள்.')],
    ['frame', t('Fill the frame', 'சட்டம் நிறைய'), t('Come close, so the letters fill the picture with a little stone round the edge.', 'எழுத்துகள் படம் முழுவதும் வரும் அளவுக்கு அருகில் செல்லுங்கள்; ஓரங்களில் சிறிது கல் தெரியட்டும்.')],
    ['light', t('Soft side light', 'பக்க வெளிச்சம்'), t('Daylight from one side shows the carving best. Turn the flash off and keep your shadow off the letters.', 'ஒரு பக்கப் பகல் வெளிச்சத்தில் செதுக்கல் நன்றாகத் தெரியும். ஃபிளாஷை அணைத்து, உங்கள் நிழல் எழுத்துகளில் விழாமல் பாருங்கள்.')],
    ['still', t('Hold still', 'அசையாமல்'), t('Wait for the letters to come sharp before you take the photo.', 'எழுத்துகள் தெளிவாகும் வரை காத்திருந்து பிறகு படம் எடுங்கள்.')],
  ]
  return (
    <div className="m-pane">
      <main id="m-main" className="m-pane-main">
        <h1 className="m-title">{t('Account', 'கணக்கு')}</h1>

        <section className="m-profile" aria-label={t('Signed in as', 'உள்நுழைந்தவர்')}>
          <span className="m-avatar" aria-hidden="true">{(user.name || '?').trim().charAt(0).toUpperCase()}</span>
          <span className="m-profile-text">
            <strong>{user.name}</strong>
            <span title={user.email}>{user.email}</span>
          </span>
        </section>

        <section className="m-group" aria-labelledby="m-lang-title">
          <div className="m-row">
            <span id="m-lang-title" className="m-row-label">{t('Language', 'மொழி')}</span>
            <LangToggle className="m-lang--wide" />
          </div>
        </section>

        {install && (
          <section className="m-group" aria-labelledby="m-install-title">
            <div className="m-row m-row--stack">
              <span className="m-row-head"><Icon name="install" /><span id="m-install-title" className="m-row-label">{t('Add to your home screen', 'முகப்புத் திரையில் சேர்')}</span></span>
              {install.kind === 'prompt' ? (
                <>
                  <p className="m-small">{t('Open the reader like an app, straight from your home screen.', 'முகப்புத் திரையிலிருந்தே இதை ஒரு செயலி போலத் திறக்கலாம்.')}</p>
                  <button type="button" className="m-btn m-btn--small" onClick={install.run}>{t('Install', 'நிறுவு')}</button>
                </>
              ) : (
                <p className="m-small">{t('In Safari, tap the Share button, then “Add to Home Screen”.', 'Safari-யில் பகிர் (Share) பொத்தானைத் தொட்டு, “Add to Home Screen” என்பதைத் தேர்வு செய்யுங்கள்.')}</p>
              )}
            </div>
          </section>
        )}

        <section className="m-group" aria-labelledby="m-acct-title">
          <h2 id="m-acct-title" className="m-group-title">{t('Your account', 'உங்கள் கணக்கு')}</h2>
          <details className="m-row m-disclose">
            <summary>{withoutPassword(user) ? t('Set a password', 'கடவுச்சொல் அமை') : t('Change password', 'கடவுச்சொல்லை மாற்று')}<Icon name="chevron" className="m-icon m-disclose-chev" /></summary>
            <ChangePassword look={PHONE} />
          </details>
          <details className="m-row m-disclose">
            <summary>
              <span className="m-disclose-label">{t('Two-step sign-in', 'இரண்டு-படி உள்நுழைவு')}
                <span className={`m-disclose-state${user.two_factor ? ' is-on' : ''}`}>{user.two_factor ? t('On', 'இயக்கத்தில்') : t('Off', 'நிறுத்தத்தில்')}</span>
              </span>
              <Icon name="chevron" className="m-icon m-disclose-chev" />
            </summary>
            <TwoStep look={PHONE} />
          </details>
          <details className="m-row m-disclose">
            <summary>{t('Download my readings', 'என் வாசிப்புகளைப் பதிவிறக்கு')}<Icon name="chevron" className="m-icon m-disclose-chev" /></summary>
            <DownloadData look={PHONE} />
          </details>
          <details className="m-row m-disclose">
            <summary>{t('Sign out everywhere', 'எல்லா இடங்களிலிருந்தும் வெளியேறு')}<Icon name="chevron" className="m-icon m-disclose-chev" /></summary>
            <SignOutEverywhere look={PHONE} />
          </details>
        </section>

        <section className="m-group" aria-labelledby="m-help-title">
          <h2 id="m-help-title" className="m-group-title">{t('Help', 'உதவி')}</h2>
          <details className="m-row m-disclose">
            <summary>{t('How to photograph an inscription', 'கல்வெட்டை எப்படிப் படம் எடுப்பது')}<Icon name="chevron" className="m-icon m-disclose-chev" /></summary>
            <ul className="m-tips-list">
              {tips.map(([icon, head, body]) => (
                <li key={icon}><Icon name={icon} /><span><strong>{head}</strong><span>{body}</span></span></li>
              ))}
            </ul>
          </details>
          <details className="m-row m-disclose">
            <summary>{t('What the reading is, and is not', 'இந்த முடிவு எது, எது அல்ல')}<Icon name="chevron" className="m-icon m-disclose-chev" /></summary>
            <p className="m-body">{t('The letters are read by a model trained on Tamil inscriptions, and the meaning is drafted by a language model. It is a first reading, to help you study the inscription: have it checked by an epigraphist before you cite it.',
              'தமிழ்க் கல்வெட்டுகளில் பயிற்சி பெற்ற மாதிரி எழுத்துகளைப் படிக்கிறது; ஒரு மொழி மாதிரி அதன் பொருளை வரைவாக எழுதுகிறது. இது கல்வெட்டை ஆராய உதவும் முதல் வாசிப்பு மட்டுமே: மேற்கோள் காட்டும் முன் ஒரு கல்வெட்டு அறிஞரிடம் சரிபார்த்துக்கொள்ளுங்கள்.')}</p>
          </details>
        </section>

        <section className="m-group" aria-labelledby="m-about-title">
          <h2 id="m-about-title" className="m-group-title">{t('The Institute', 'நிறுவனம்')}</h2>
          <div className="m-row m-row--stack">
            <strong className="m-row-label">{t(SITE.institution.en, SITE.institution.ta)}</strong>
            <p className="m-small">{t(SITE.status.en, SITE.status.ta)}</p>
            <p className="m-small">{t(SITE.address.en.join(', '), SITE.address.ta.join(', '))}</p>
          </div>
          <a className="m-row m-row--link" href={SITE.phone.href}><Icon name="phone" /><span>{SITE.phone.label}</span></a>
          <a className="m-row m-row--link" href={`mailto:${SITE.email}`}><Icon name="mail" /><span>{SITE.email}</span></a>
          <a className="m-row m-row--link" href={SITE.links[0].href} target="_blank" rel="noopener noreferrer"><Icon name="link" /><span>{t(SITE.links[0].en, SITE.links[0].ta)}</span></a>
          <a className="m-row m-row--link" href={SITE.links[1].href} target="_blank" rel="noopener noreferrer"><Icon name="link" /><span>{t(SITE.links[1].en, SITE.links[1].ta)}</span></a>
          <a className="m-row m-row--link" href={LEGAL.privacy} target="_blank" rel="noopener"><Icon name="info" /><span>{t('Privacy notice', 'தனியுரிமை அறிவிப்பு')}</span></a>
          <a className="m-row m-row--link" href={LEGAL.terms} target="_blank" rel="noopener"><Icon name="info" /><span>{t('Terms of use', 'பயன்பாட்டு விதிமுறைகள்')}</span></a>
        </section>

        <button type="button" className="m-btn m-btn--block m-btn--danger" onClick={onSignOut}>
          <Icon name="out" />{t('Sign out', 'வெளியேறு')}
        </button>

        <section className="m-acct-delete" aria-labelledby="m-delete-title">
          <h2 id="m-delete-title" className="m-group-title">{t('Delete account', 'கணக்கை நீக்கு')}</h2>
          <DeleteAccount look={PHONE} />
        </section>
      </main>
    </div>
  )
}
