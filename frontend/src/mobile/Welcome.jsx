import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { forgotPassword, getAuthConfig, register, signIn, signInCode, signInGoogle } from '../auth'
import { LEGAL } from '../account/legal'
import GoogleButton, { useGoogleClientId } from '../account/GoogleButton'
import { SITE } from '../site'
import { useSlow } from '../useSlow'
import { useBackStep } from './back'
import { ActionBar, FlowBar, Icon, TopBar } from './ui'

// Before signing in: what the system does, in three steps, and the two ways in.
// Signing in (or creating an account) is a screen of its own over this one,
// with "Continue with Google" at its top where the server offers it.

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
  const [mode, setMode] = useState(initial) // signin | register | forgot | code
  const [code, setCode] = useState('')
  const [mfa, setMfa] = useState(null) // the half-way token after a right password
  const [sent, setSent] = useState(null)
  const [canReset, setCanReset] = useState(false)
  useEffect(() => { getAuthConfig().then(c => setCanReset(!!c?.password_reset)) }, [])
  const withGoogle = !!useGoogleClientId()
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
  useEffect(() => { setError(null); setBad(null); setSent(null) }, [mode])
  const stepped = useRef(false)
  useEffect(() => {
    // a later step (code, forgotten password) starts at its field
    if (!stepped.current) { stepped.current = true; return }
    form.current?.querySelector('input')?.focus()
  }, [mode])

  const registering = mode === 'register'
  const asking = mode === 'code'
  const forgot = mode === 'forgot'
  const backToSignIn = () => { setMode('signin'); setMfa(null); setCode('') }
  async function google(credential) {
    if (busy) return
    setError(null); setBad(null); setBusy(true)
    try {
      const s = await signInGoogle(credential)
      if (s?.mfa_required) { setMfa(s.mfa_token); setCode(''); setMode('code'); setBusy(false) }
      // otherwise the session changes: the signed-in screens take over from here
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError(null); setBad(null)
    const fail = (field, msg) => {
      setBad(field); setError(msg)
      form.current?.querySelector(`[data-field="${field}"]`)?.focus()
    }
    if (asking) {
      if (code.trim().length < 6) return fail('code', t('Enter the code from your app.', 'செயலியின் குறியீட்டை உள்ளிடுங்கள்.'))
      setBusy(true)
      try {
        await signInCode(mfa, code)
      } catch (err) {
        if (err.status === 401 && /too long/i.test(err.en || err.message)) { setMode('signin'); setMfa(null); setPassword('') }
        setError(err.message); setBusy(false)
      }
      return
    }
    if (registering && !name.trim()) return fail('name', t('Enter your name.', 'உங்கள் பெயரை உள்ளிடுங்கள்.'))
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return fail('email', t('Enter a valid email address.', 'சரியான மின்னஞ்சல் முகவரியை உள்ளிடுங்கள்.'))
    if (forgot) {
      setBusy(true)
      try {
        const d = await forgotPassword(email.trim())
        setSent(d.message || t('If that email has an account here, a link is on its way.', 'அந்த மின்னஞ்சலுக்குக் கணக்கு இருந்தால், இணைப்பு அனுப்பப்படுகிறது.'))
      } catch (err) { setError(err.message) }
      setBusy(false)
      return
    }
    if (registering && password.length < 8) return fail('password', t('The password needs at least 8 characters.', 'கடவுச்சொல்லில் குறைந்தது 8 எழுத்துகள் வேண்டும்.'))
    if (!password) return fail('password', t('Enter your password.', 'கடவுச்சொல்லை உள்ளிடுங்கள்.'))
    setBusy(true)
    try {
      if (registering) await register(name.trim(), email.trim(), password)
      else {
        const s = await signIn(email.trim(), password)
        if (s?.mfa_required) { setMfa(s.mfa_token); setCode(''); setMode('code'); setBusy(false); return }
      }
      // the session changes: the signed-in screens take over from here
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="m-screen m-auth">
      <FlowBar title={registering ? t('Create an account', 'புதிய கணக்கு') : asking ? t('One more step', 'இன்னும் ஒரு படி') : forgot ? t('New password', 'புதிய கடவுச்சொல்') : t('Sign in', 'உள்நுழை')}
        onBack={asking || forgot ? backToSignIn : onClose} backLabel={t('Back', 'பின்செல்')} />
      <form ref={form} className="m-auth-form" onSubmit={submit} noValidate>
        {asking || forgot ? (
          <>
            <p className="m-auth-lede">{asking
              ? t('Enter the code your authenticator app shows for this account.', 'இந்தக் கணக்கிற்கு உங்கள் அங்கீகாரச் செயலி காட்டும் குறியீட்டை உள்ளிடுங்கள்.')
              : t('Enter your account’s email. We will send a link to set a new password; it works for 30 minutes.', 'உங்கள் கணக்கின் மின்னஞ்சலை உள்ளிடுங்கள். புதிய கடவுச்சொல் அமைக்க ஓர் இணைப்பை அனுப்புவோம்; அது 30 நிமிடங்கள் செல்லும்.')}</p>
            {asking ? (
              <div className="m-field">
                <label htmlFor={`${ids}-code`}>{t('Code', 'குறியீடு')}</label>
                <input id={`${ids}-code`} data-field="code" aria-invalid={bad === 'code'} aria-describedby={`${ids}-code-hint`} type="text" inputMode="numeric"
                  autoComplete="one-time-code" maxLength={20} spellCheck={false} autoCapitalize="none" value={code} onChange={e => setCode(e.target.value)} />
                <p id={`${ids}-code-hint`} className="m-field-hint">{t('Lost your phone? Enter one of your recovery codes instead.', 'கைபேசி தொலைந்ததா? அதற்குப் பதிலாக ஒரு மீட்புக் குறியீட்டை உள்ளிடுங்கள்.')}</p>
              </div>
            ) : (
              <div className="m-field">
                <label htmlFor={`${ids}-email`}>{t('Email', 'மின்னஞ்சல்')}</label>
                <input id={`${ids}-email`} data-field="email" aria-invalid={bad === 'email'} type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                  value={email} onChange={e => setEmail(e.target.value)} />
              </div>
            )}
            <p id={`${ids}-err`} className={`m-form-error${error ? ' is-shown' : ''}`} role="alert">
              {error && <Icon name="alert" />}{error || ''}
            </p>
            {sent
              ? <p className="m-auth-sent" role="status"><Icon name="check" />{sent}</p>
              : (
                <button type="submit" className="m-btn m-btn--primary m-btn--block" disabled={busy}>
                  {busy ? t('One moment…', 'ஒரு நொடி…') : asking ? t('Sign in', 'உள்நுழை') : t('Send me a link', 'இணைப்பை அனுப்பு')}
                </button>
              )}
            <p className="m-auth-switch">
              <button type="button" className="m-link" onClick={backToSignIn}>{t('Back to sign in', 'உள்நுழைவுக்குத் திரும்பு')}</button>
            </p>
          </>
        ) : (<>
        <p className="m-auth-lede">
          {registering
            ? t('One account keeps every reading you make, on this phone and any other.', 'நீங்கள் படிக்கும் ஒவ்வொரு கல்வெட்டும் உங்கள் கணக்கில் சேமிக்கப்படும்; எந்தச் சாதனத்திலும் பார்க்கலாம்.')
            : t('Welcome back. Sign in to read and to see your readings.', 'மீண்டும் வரவேற்கிறோம். படிக்கவும், உங்கள் முடிவுகளைப் பார்க்கவும் உள்நுழையுங்கள்.')}
        </p>

        <GoogleButton onCredential={google} text={registering ? 'signup_with' : 'continue_with'} className="g-signin m-google"
          after={<p className="m-or" aria-hidden="true"><span>{t('or with your email', 'அல்லது மின்னஞ்சல் மூலம்')}</span></p>} />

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
          {!registering && canReset && (
            <p className="m-auth-forgot"><button type="button" className="m-link" onClick={() => setMode('forgot')}>{t('Forgot password?', 'கடவுச்சொல் மறந்ததா?')}</button></p>
          )}
        </div>

        <p id={`${ids}-err`} className={`m-form-error${error ? ' is-shown' : ''}`} role="alert">
          {error && <Icon name="alert" />}{error || ''}
        </p>

        <button type="submit" className="m-btn m-btn--primary m-btn--block" disabled={busy}>
          {busy
            ? (registering ? t('Creating your account…', 'கணக்கு உருவாகிறது…') : t('Signing in…', 'உள்நுழைகிறது…'))
            : (registering ? t('Create account', 'கணக்கை உருவாக்கு') : t('Sign in', 'உள்நுழை'))}
        </button>
        {(registering || withGoogle) && (
          <p className="m-auth-consent">
            {registering
              ? t('By creating an account you agree to the ', 'கணக்கை உருவாக்குவதன் மூலம் ')
              : t('New here? Continuing with Google makes your account, and you agree to the ', 'புதியவரா? Google மூலம் தொடர்ந்தால் உங்கள் கணக்கு உருவாகும்; அதன் மூலம் ')}
            <a className="m-link" href={LEGAL.terms} target="_blank" rel="noopener">{t('terms of use', 'பயன்பாட்டு விதிமுறைகளையும்')}</a>
            {t(' and the ', ' ')}
            <a className="m-link" href={LEGAL.privacy} target="_blank" rel="noopener">{t('privacy notice', 'தனியுரிமை அறிவிப்பையும்')}</a>
            {t('.', ' ஏற்கிறீர்கள்.')}
          </p>
        )}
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
        </>)}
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
