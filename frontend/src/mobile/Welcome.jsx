import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { register, signIn } from '../auth'
import { SITE } from '../site'
import { useSlow } from '../useSlow'
import { useBackStep } from './back'
import { ActionBar, FlowBar, Icon, TopBar } from './ui'

// Before signing in: what the system does, in three steps, and the two ways in.
// Signing in (or creating an account) is a screen of its own over this one.

// The idea of the system, drawn flat: a carved slab in the camera's frame, one
// of its lines chosen. Its words are those of a typical secular record ("in
// the fifteenth year of King Rajakesari, we of the village sold two maa of land").
const SLAB_ROWS = ['கோஇராசகேசரிபன்மற்கு', 'யாண்டு பதினைந்தாவது', 'ஊரோம் விற்றுக்குடுத்த', 'நிலம் இரண்டுமா']

function SlabArt() {
  return (
    <svg className="m-slab" viewBox="0 0 320 168" aria-hidden="true" focusable="false">
      <path className="m-slab-frame" d="M18 36V14h22M280 14h22v22M302 132v22h-22M40 154H18v-22" />
      <rect className="m-slab-stone" x="36" y="26" width="248" height="116" rx="8" />
      <rect className="m-slab-pick" x="50" y="59" width="220" height="24" rx="4" />
      {SLAB_ROWS.map((row, i) => (
        <text key={row} className={`m-slab-letters${i === 1 ? ' is-picked' : ''}`} x="60" y={52 + i * 24} textLength="200" lengthAdjust="spacingAndGlyphs" lang="ta">{row}</text>
      ))}
      <circle className="m-slab-badge" cx="36" cy="71" r="11" />
      <text className="m-slab-num" x="36" y="71" textAnchor="middle" dominantBaseline="central">2</text>
    </svg>
  )
}

function AuthScreen({ initial, onClose }) {
  const { t } = useLang()
  const [mode, setMode] = useState(initial) // signin | register
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [bad, setBad] = useState(null) // the field at fault: name | email | password
  const waking = useSlow(busy)
  const ids = useId()
  const form = useRef(null)
  useBackStep(true, onClose)

  // As on the temple site, the form opens empty: the fields are read-only
  // (browsers do not fill those in) until the visitor first touches the
  // screen or types. A password manager still offers itself on that touch.
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (armed) return undefined
    const arm = () => {
      form.current?.querySelectorAll('input').forEach(el => { el.readOnly = false })
      setArmed(true)
    }
    document.addEventListener('pointerdown', arm, true)
    document.addEventListener('keydown', arm, true)
    return () => {
      document.removeEventListener('pointerdown', arm, true)
      document.removeEventListener('keydown', arm, true)
    }
  }, [armed])
  useEffect(() => { setError(null); setBad(null) }, [mode])

  const registering = mode === 'register'
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError(null); setBad(null)
    const fail = (field, msg) => {
      setBad(field); setError(msg)
      form.current?.querySelector(`[data-field="${field}"]`)?.focus()
    }
    if (registering && !name.trim()) return fail('name', t('Enter your name.', 'உங்கள் பெயரை உள்ளிடுங்கள்.'))
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return fail('email', t('Enter a valid email address.', 'சரியான மின்னஞ்சல் முகவரியை உள்ளிடுங்கள்.'))
    if (registering && password.length < 8) return fail('password', t('The password needs at least 8 characters.', 'கடவுச்சொல்லில் குறைந்தது 8 எழுத்துகள் வேண்டும்.'))
    if (!password) return fail('password', t('Enter your password.', 'கடவுச்சொல்லை உள்ளிடுங்கள்.'))
    setBusy(true)
    try {
      if (registering) await register(name.trim(), email.trim(), password)
      else await signIn(email.trim(), password)
      // the session changes: the signed-in screens take over from here
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="m-screen m-auth">
      <FlowBar title={registering ? t('Create an account', 'புதிய கணக்கு') : t('Sign in', 'உள்நுழை')}
        onBack={onClose} backLabel={t('Back', 'பின்செல்')} />
      <form ref={form} className="m-auth-form" onSubmit={submit} noValidate>
        <p className="m-auth-lede">
          {registering
            ? t('One account keeps every reading you make, on this phone and any other.', 'நீங்கள் படிக்கும் ஒவ்வொரு கல்வெட்டும் உங்கள் கணக்கில் சேமிக்கப்படும்; எந்தச் சாதனத்திலும் பார்க்கலாம்.')
            : t('Welcome back. Sign in to read and to see your readings.', 'மீண்டும் வரவேற்கிறோம். படிக்கவும், உங்கள் முடிவுகளைப் பார்க்கவும் உள்நுழையுங்கள்.')}
        </p>

        {registering && (
          <div className="m-field">
            <label htmlFor={`${ids}-name`}>{t('Name', 'பெயர்')}</label>
            <input id={`${ids}-name`} data-field="name" aria-invalid={bad === 'name'} aria-describedby={bad === 'name' ? `${ids}-err` : undefined} type="text" autoComplete="name" maxLength={80} readOnly={!armed}
              value={name} onChange={e => setName(e.target.value)} />
          </div>
        )}
        <div className="m-field">
          <label htmlFor={`${ids}-email`}>{t('Email', 'மின்னஞ்சல்')}</label>
          <input id={`${ids}-email`} data-field="email" aria-invalid={bad === 'email'} aria-describedby={bad === 'email' ? `${ids}-err` : undefined} type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
            readOnly={!armed} value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        <div className="m-field">
          <label htmlFor={`${ids}-pw`}>{t('Password', 'கடவுச்சொல்')}</label>
          <div className="m-pw">
            <input id={`${ids}-pw`} data-field="password" type={showPw ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'}
              aria-invalid={bad === 'password'}
              aria-describedby={bad === 'password' ? `${ids}-err` : registering ? `${ids}-pw-hint` : undefined}
              readOnly={!armed} value={password} onChange={e => setPassword(e.target.value)} />
            <button type="button" className="m-pw-show" onClick={() => setShowPw(v => !v)} aria-pressed={showPw}
              aria-label={showPw ? t('Hide password', 'கடவுச்சொல்லை மறை') : t('Show password', 'கடவுச்சொல்லைக் காட்டு')}>
              {showPw ? t('Hide', 'மறை') : t('Show', 'காட்டு')}
            </button>
          </div>
          {registering && bad !== 'password' && <p id={`${ids}-pw-hint`} className="m-field-hint">{t('At least 8 characters.', 'குறைந்தது 8 எழுத்துகள்.')}</p>}
        </div>

        <p id={`${ids}-err`} className={`m-form-error${error ? ' is-shown' : ''}`} role="alert">
          {error && <Icon name="alert" />}{error || ''}
        </p>

        <button type="submit" className="m-btn m-btn--primary m-btn--block" disabled={busy}>
          {busy
            ? (registering ? t('Creating your account…', 'கணக்கு உருவாகிறது…') : t('Signing in…', 'உள்நுழைகிறது…'))
            : (registering ? t('Create account', 'கணக்கை உருவாக்கு') : t('Sign in', 'உள்நுழை'))}
        </button>
        {waking && (
          <p className="m-note" role="status">{t('The server is waking up after a quiet spell. The first sign-in can take up to a minute.',
            'சிறிது நேரம் யாரும் பயன்படுத்தாததால் சர்வர் தொடங்குகிறது. முதல் உள்நுழைவுக்கு ஒரு நிமிடம் வரை ஆகலாம்.')}</p>
        )}

        <p className="m-auth-switch">
          {registering ? t('Already have an account?', 'ஏற்கெனவே கணக்கு உள்ளதா?') : t('New here?', 'புதியவரா?')}{' '}
          <button type="button" className="m-link" onClick={() => setMode(registering ? 'signin' : 'register')}>
            {registering ? t('Sign in', 'உள்நுழையுங்கள்') : t('Create an account', 'கணக்கை உருவாக்குங்கள்')}
          </button>
        </p>
      </form>
    </div>
  )
}

export default function Welcome() {
  const { t } = useLang()
  const [auth, setAuth] = useState(null) // null | signin | register
  const steps = [
    [t('Photograph the inscription', 'கல்வெட்டைப் படம் எடுங்கள்'), t('Stone, copper plate, paper copy or palm leaf.', 'கல், செப்பேடு, காகிதப் படி அல்லது ஓலைச்சுவடி.')],
    [t('Choose the lines', 'வரிகளைத் தேர்வு செய்யுங்கள்'), t('The lines are found for you: tap the ones you want.', 'வரிகள் தானாகக் கண்டறியப்படும்: வேண்டியவற்றைத் தொடுங்கள்.')],
    [t('Read the meaning', 'பொருளைப் படியுங்கள்'), t('As carved, in modern Tamil and in English.', 'கல்லில் உள்ளபடி, இன்றைய தமிழில், ஆங்கிலத்தில்.')],
  ]

  if (auth) return <AuthScreen initial={auth} onClose={() => setAuth(null)} />

  return (
    <div className="m-screen m-welcome">
      <TopBar />
      <main id="m-main" className="m-welcome-main">
        <p className="m-eyebrow">{t(SITE.institution.en, SITE.institution.ta)}</p>
        <h1 className="m-display">{t('Read Tamil inscriptions from a photograph', 'புகைப்படத்திலிருந்து தமிழ்க் கல்வெட்டுகளைப் படியுங்கள்')}</h1>
        <p className="m-lede">{t('Point your camera at an inscription. The letters are read and set out in modern Tamil and in English.',
          'கல்வெட்டை உங்கள் கேமராவில் படம் எடுங்கள். அதன் எழுத்துகள் படிக்கப்பட்டு, இன்றைய தமிழிலும் ஆங்கிலத்திலும் தரப்படும்.')}</p>

        <SlabArt />

        <ol className="m-how" aria-label={t('How it works', 'இது எப்படிச் செயல்படுகிறது')}>
          {steps.map(([head, body], i) => (
            <li key={head}>
              <span className="m-how-n" aria-hidden="true">{i + 1}</span>
              <span><strong>{head}</strong><span>{body}</span></span>
            </li>
          ))}
        </ol>

        <p className="m-welcome-foot">{t(SITE.owner.en, SITE.owner.ta)}</p>
      </main>
      <ActionBar>
        <button type="button" className="m-btn m-btn--primary m-btn--grow" onClick={() => setAuth('register')}>{t('Create an account', 'புதிய கணக்கு')}</button>
        <button type="button" className="m-btn m-btn--grow" onClick={() => setAuth('signin')}>{t('Sign in', 'உள்நுழை')}</button>
      </ActionBar>
    </div>
  )
}
