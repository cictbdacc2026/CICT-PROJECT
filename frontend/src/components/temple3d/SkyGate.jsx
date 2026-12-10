import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../i18n'
import { signIn, register } from '../../auth'
import { useSlow } from '../../useSlow'
import '../../theme/temple3d.css'

// Sign-in that belongs to the sky: an ivory gate card under the title, sealed
// with the letter த. The journey below stays still until the visitor is known;
// then the card lifts away like mist and the visitor scrolls down.

export default function SkyGate({ onSignedIn, leaving }) {
  const { t } = useLang()
  const [mode, setMode] = useState('signin') // 'signin' | 'register'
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
    }
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  useEffect(() => { setError(null) }, [mode])
  useEffect(() => {
    // focus the first field once the mist has settled, without jumping the page
    const id = setTimeout(() => first.current?.focus({ preventScroll: true }), 900)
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
      const s = mode === 'signin'
        ? await signIn(email.trim(), password)
        : await register(name.trim(), email.trim(), password)
      onSignedIn?.(s)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const registering = mode === 'register'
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
        </div>

        <p className={`sky-error${error ? ' has-error' : ''}`} role="alert" aria-live="assertive">{error || ''}</p>

        <button type="submit" className="sky-enter" disabled={busy}>
          <span>{busy
            ? t('Signing in…', 'உள்நுழைகிறது…')
            : registering ? t('Create account and enter', 'கணக்கை உருவாக்கி உள்ளே செல்') : t('Enter', 'உள்ளே செல்')}</span>
        </button>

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
