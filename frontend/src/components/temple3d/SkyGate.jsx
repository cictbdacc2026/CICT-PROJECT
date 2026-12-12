import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../i18n'
import { forgotPassword, getAuthConfig, register, signIn, signInCode, signInGoogle } from '../../auth'
import { LEGAL } from '../../account/legal'
import GoogleButton, { useGoogleClientId } from '../../account/GoogleButton'
import { useSlow } from '../../useSlow'
import '../../theme/temple3d.css'

// Sign-in that belongs to the sky: an ivory gate card under the title, sealed
// with the letter த. The journey below stays still until the visitor is known;
// then the card lifts away like mist and the visitor scrolls down.
// Besides signing in and creating an account, the card asks for the code of
// two-step sign-in when the account has it, and sends a link to set a new
// password when the server can send email. Where the server has a Google
// client ID, "Sign in with Google" sits under Enter (and makes the account the
// first time).

export default function SkyGate({ onSignedIn, leaving }) {
  const { t } = useLang()
  const [mode, setMode] = useState('signin') // 'signin' | 'register' | 'forgot' | 'code'
  const [code, setCode] = useState('')
  const [mfa, setMfa] = useState(null) // the half-way token after a right password
  const [sent, setSent] = useState(null) // the forgotten-password answer
  const [canReset, setCanReset] = useState(false)
  useEffect(() => { getAuthConfig().then(c => setCanReset(!!c?.password_reset)) }, [])
  const withGoogle = !!useGoogleClientId()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const waking = useSlow(busy) // the server is waking from sleep
  const first = useRef(null)
  const form = useRef(null)
  const ids = useId()

  // The gate always opens empty, on a reload too. The fields stay read-only
  // (browsers do not fill those in) until the visitor first touches the page
  // or types; that first press itself goes through, as the fields are freed
  // before it lands. A page brought back from the browser's history is
  // emptied as well.
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (armed) return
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
  useEffect(() => {
    const reset = e => {
      if (!e.persisted) return
      setName(''); setEmail(''); setPassword(''); setShowPw(false); setError(null); setBusy(false)
      setCode(''); setMfa(null); setSent(null); setMode('signin')
    }
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  useEffect(() => { setError(null); setSent(null) }, [mode])
  const settled = useRef(false)
  useEffect(() => {
    // focus the first field once the mist has settled (later steps at once), without jumping the page
    const id = setTimeout(() => { settled.current = true; first.current?.focus({ preventScroll: true }) }, settled.current ? 60 : 900)
    return () => clearTimeout(id)
  }, [mode])

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError(null)
    if (mode === 'register' && password.length < 8) {
      setError(t('The password needs at least 8 characters.', 'கடவுச்சொல்லில் குறைந்தது 8 எழுத்துகள் வேண்டும்.'))
      return
    }
    setBusy(true)
    try {
      if (mode === 'forgot') {
        const d = await forgotPassword(email.trim())
        setSent(d.message || t('If that email has an account here, a link is on its way.', 'அந்த மின்னஞ்சலுக்குக் கணக்கு இருந்தால், இணைப்பு அனுப்பப்படுகிறது.'))
        setBusy(false)
        return
      }
      const s = mode === 'code'
        ? await signInCode(mfa, code)
        : mode === 'signin'
          ? await signIn(email.trim(), password)
          : await register(name.trim(), email.trim(), password)
      if (s?.mfa_required) {
        // a right password, and the account asks for its app's code as well
        setMfa(s.mfa_token); setCode(''); setMode('code'); setBusy(false)
        return
      }
      onSignedIn?.(s)
    } catch (err) {
      if (mode === 'code' && err.status === 401 && /too long/i.test(err.en || err.message)) {
        setMode('signin'); setMfa(null); setPassword('')
      }
      setError(err.message)
      setBusy(false)
    }
  }

  async function google(credential) {
    if (busy) return
    setError(null); setBusy(true)
    try {
      const s = await signInGoogle(credential)
      if (s?.mfa_required) { setMfa(s.mfa_token); setCode(''); setMode('code'); setBusy(false); return }
      onSignedIn?.(s)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const registering = mode === 'register'
  const asking = mode === 'code'
  const forgot = mode === 'forgot'
  if (asking || forgot) {
    return (
      <div className={`sky-gate${leaving ? ' is-leaving' : ''}`}>
        <form ref={form} className="sky-gate-form" onSubmit={submit} noValidate aria-labelledby={`${ids}-title`}>
          <p id={`${ids}-title`} className="sky-gate-title">
            {asking ? t('One more step', 'இன்னும் ஒரு படி') : t('Set a new password', 'புதிய கடவுச்சொல் அமைக்க')}
          </p>
          <Lamp />
          {asking ? (
            <label className="sky-field">
              <span>{t('Code from your authenticator app', 'அங்கீகாரச் செயலியின் குறியீடு')}</span>
              <input ref={first} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={20} spellCheck={false}
                aria-describedby={`${ids}-code-hint`} value={code} onChange={e => setCode(e.target.value)} />
              <span id={`${ids}-code-hint`} className="sky-hint">{t('Lost your phone? Enter one of your recovery codes instead.', 'கைபேசி தொலைந்ததா? அதற்குப் பதிலாக ஒரு மீட்புக் குறியீட்டை உள்ளிடுங்கள்.')}</span>
            </label>
          ) : (
            <label className="sky-field">
              <span>{t('Email', 'மின்னஞ்சல்')}</span>
              <input ref={first} type="email" autoComplete="email" inputMode="email" placeholder="you@example.com"
                value={email} onChange={e => setEmail(e.target.value)} />
            </label>
          )}
          <p className={`sky-error${error ? ' has-error' : ''}`} role="alert" aria-live="assertive">{error || ''}</p>
          {sent ? (
            <p className="sky-sent" role="status">{sent}</p>
          ) : (
            <button type="submit" className="sky-enter" disabled={busy || (asking && code.trim().length < 6) || (forgot && !email.trim())}>
              <span>{busy
                ? t('One moment…', 'ஒரு நொடி…')
                : asking ? t('Enter', 'உள்ளே செல்') : t('Send me a link', 'இணைப்பை அனுப்பு')}</span>
            </button>
          )}
          <p className="sky-note">
            <button type="button" className="sky-link" onClick={() => { setMode('signin'); setMfa(null); setCode('') }}>
              {t('Back to sign in', 'உள்நுழைவுக்குத் திரும்பு')}
            </button>
          </p>
        </form>
      </div>
    )
  }
  return (
    <div className={`sky-gate${leaving ? ' is-leaving' : ''}`}>
      <form ref={form} className="sky-gate-form" onSubmit={submit} noValidate aria-labelledby={`${ids}-title`}>
        <div className="sky-tabs" role="group" aria-label={t('Account', 'கணக்கு')}>
          <button type="button" aria-pressed={!registering} onClick={() => setMode('signin')}>{t('Sign in', 'உள்நுழை')}</button>
          <button type="button" aria-pressed={registering} onClick={() => setMode('register')}>{t('Create an account', 'புதிய கணக்கு')}</button>
        </div>

        <p id={`${ids}-title`} className="sky-gate-title">
          {registering
            ? t('Join to read the inscriptions', 'கல்வெட்டுகளைப் படிக்க இணையுங்கள்')
            : t('Welcome back', 'மீண்டும் வரவேற்கிறோம்')}
        </p>
        <Lamp />

        {registering && (
          <label className="sky-field">
            <span>{t('Name', 'பெயர்')}</span>
            <input ref={first} type="text" autoComplete="name" required maxLength={80} placeholder={t('Your name', 'உங்கள் பெயர்')}
              readOnly={!armed} value={name} onChange={e => setName(e.target.value)} />
          </label>
        )}
        <label className="sky-field">
          <span>{t('Email', 'மின்னஞ்சல்')}</span>
          <input ref={registering ? undefined : first} type="email" autoComplete="email" required inputMode="email" placeholder="you@example.com"
            readOnly={!armed} value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <div className="sky-field">
          <label htmlFor={`${ids}-pw`}>{t('Password', 'கடவுச்சொல்')}</label>
          <span className="sky-pw">
            <input id={`${ids}-pw`} type={showPw ? 'text' : 'password'} required minLength={registering ? 8 : 1}
              autoComplete={registering ? 'new-password' : 'current-password'}
              aria-describedby={registering ? `${ids}-pw-hint` : undefined}
              readOnly={!armed} value={password} onChange={e => setPassword(e.target.value)} />
            <button type="button" className="sky-reveal" onClick={() => setShowPw(v => !v)}
              aria-pressed={showPw} aria-label={t('Show password', 'கடவுச்சொல்லைக் காட்டு')}>
              {showPw ? t('Hide', 'மறை') : t('Show', 'காட்டு')}
            </button>
          </span>
          {registering && <span id={`${ids}-pw-hint`} className="sky-hint">{t('Use 8 or more characters.', 'குறைந்தது 8 எழுத்துகள் இருக்கட்டும்.')}</span>}
          {!registering && canReset && (
            <button type="button" className="sky-link sky-forgot" onClick={() => setMode('forgot')}>{t('Forgot password?', 'கடவுச்சொல் மறந்ததா?')}</button>
          )}
        </div>

        <p className={`sky-error${error ? ' has-error' : ''}`} role="alert" aria-live="assertive">{error || ''}</p>

        <button type="submit" className="sky-enter" disabled={busy}>
          <span>{busy
            ? t('Signing in…', 'உள்நுழைகிறது…')
            : registering ? t('Create account and enter', 'கணக்கை உருவாக்கி உள்ளே செல்') : t('Enter', 'உள்ளே செல்')}</span>
        </button>
        <GoogleButton onCredential={google} text={registering ? 'signup_with' : 'signin_with'} className="sky-google"
          lead={<p className="sky-or" aria-hidden="true"><span>{t('or', 'அல்லது')}</span></p>} />
        {(registering || withGoogle) && (
          <p className="sky-consent">
            {registering
              ? t('By creating an account you agree to the ', 'கணக்கை உருவாக்குவதன் மூலம் ')
              : t('New here? Signing in with Google makes your account, and you agree to the ', 'புதியவரா? Google மூலம் உள்நுழைந்தால் உங்கள் கணக்கு உருவாகும்; அதன் மூலம் ')}
            <a href={LEGAL.terms} target="_blank" rel="noopener">{t('terms of use', 'பயன்பாட்டு விதிமுறைகளையும்')}</a>
            {t(' and the ', ' ')}
            <a href={LEGAL.privacy} target="_blank" rel="noopener">{t('privacy notice', 'தனியுரிமை அறிவிப்பையும்')}</a>
            {t('.', ' ஏற்கிறீர்கள்.')}
          </p>
        )}

        <p className={`sky-note${waking ? ' is-waking' : ''}`} role="status">
          {waking
            ? t('Waking the server: after a quiet spell the first sign-in can take up to a minute.', 'சர்வர் தொடங்குகிறது: சிறிது நேரம் யாரும் பயன்படுத்தாவிட்டால், முதல் உள்நுழைவுக்கு ஒரு நிமிடம் வரை ஆகலாம்.')
            : t('Your readings are kept safely in your account.', 'நீங்கள் படிக்கும் கல்வெட்டுகள் உங்கள் கணக்கில் பாதுகாப்பாகச் சேமிக்கப்படும்.')}
        </p>
      </form>
    </div>
  )
}

/* A small agal lamp between two fading threads: the same flame the workspace uses. */
function Lamp() {
  return (
    <svg className="sky-orn" viewBox="0 0 120 14" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="sky-orn-l" x1="0" x2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0" /><stop offset="1" stopColor="currentColor" stopOpacity="0.85" /></linearGradient>
        <linearGradient id="sky-orn-r" x1="0" x2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.85" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient>
      </defs>
      <rect x="4" y="10.4" width="44" height="0.9" fill="url(#sky-orn-l)" />
      <rect x="72" y="10.4" width="44" height="0.9" fill="url(#sky-orn-r)" />
      <path d="M60 0.6c1.9 2.6 3.1 4.4 3.1 6.1a3.1 3.1 0 0 1-6.2 0c0-1.7 1.2-3.5 3.1-6.1z" fill="currentColor" />
      <path d="M52.5 9.6h15a7.5 3.4 0 0 1-15 0z" fill="currentColor" opacity="0.9" />
    </svg>
  )
}
