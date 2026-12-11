import { useEffect, useId, useRef, useState } from 'react'
import { checkResetLink, resetPassword } from '../auth'
import { initialLang, storeLang } from '../i18n'
import { SITE } from '../site'
import './shell.css'

// The page a password-reset email links to (…/?reset=<token>), for both
// sites: choose a new password, then sign in with it. main.jsx takes the
// token out of the address at once, so it is not left in the history.

export default function ResetPassword({ token, onDone }) {
  const [lang, setLangRaw] = useState(initialLang)
  const setLang = l => { setLangRaw(l); storeLang(l); document.documentElement.lang = l }
  const t = (en, ta) => (lang === 'ta' ? ta : en)
  const ids = useId()
  const [state, setState] = useState('checking') // checking | ready | invalid | done
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const field = useRef(null)
  const heading = useRef(null)

  useEffect(() => {
    document.documentElement.classList.add('shell-on')
    return () => document.documentElement.classList.remove('shell-on')
  }, [])
  useEffect(() => {
    let live = true
    checkResetLink(token)
      .then(ok => { if (live) setState(ok ? 'ready' : 'invalid') })
      .catch(() => { if (live) { setState('ready') } }) // unreachable now: let them try, the answer will say
    return () => { live = false }
  }, [token])
  useEffect(() => {
    if (state === 'ready') field.current?.focus()
    else if (state !== 'checking') heading.current?.focus()
  }, [state])

  const submit = async e => {
    e.preventDefault()
    if (busy) return
    if (password.length < 8) return setError(t('Use at least 8 characters.', 'குறைந்தது 8 எழுத்துகள் பயன்படுத்துங்கள்.'))
    setBusy(true); setError(null)
    try {
      await resetPassword(token, password)
      setState('done')
    } catch (err) {
      if (err.status === 400) setState('invalid')
      else setError(err.message)
    }
    setBusy(false)
  }

  return (
    <main className="shell-page">
      <div className="shell-card">
        <div className="shell-top">
          <img className="shell-mark" src={`${import.meta.env.BASE_URL}images/cict-emblem.webp`} alt="" width="56" height="56" />
          <div className="shell-lang" role="group" aria-label={t('Language', 'மொழி')}>
            <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
            <button type="button" lang="ta" aria-pressed={lang === 'ta'} onClick={() => setLang('ta')}>தமிழ்</button>
          </div>
        </div>
        <p className="shell-kicker">{t(SITE.portal.en, SITE.portal.ta)}</p>

        {state === 'checking' && <p className="shell-wait" role="status">{t('Checking the link…', 'இணைப்பு சரிபார்க்கப்படுகிறது…')}</p>}

        {state === 'invalid' && (
          <>
            <h1 ref={heading} tabIndex={-1}>{t('This link has expired', 'இந்த இணைப்பு காலாவதியாகிவிட்டது')}</h1>
            <p>{t('A link to set a new password works once, for 30 minutes. Ask for a new one from “Forgot password?” on the sign-in screen.',
              'புதிய கடவுச்சொல் அமைக்கும் இணைப்பு ஒரு முறை, 30 நிமிடங்கள் மட்டுமே செல்லும். உள்நுழைவுத் திரையில் உள்ள “கடவுச்சொல் மறந்ததா?” மூலம் புதிய இணைப்பைக் கேளுங்கள்.')}</p>
            <div className="shell-actions"><button type="button" className="shell-btn shell-btn--primary" onClick={onDone}>{t('Go to sign in', 'உள்நுழைவுக்குச் செல்')}</button></div>
          </>
        )}

        {state === 'done' && (
          <>
            <h1 ref={heading} tabIndex={-1}>{t('Your password is changed', 'உங்கள் கடவுச்சொல் மாற்றப்பட்டது')}</h1>
            <p>{t('Sign in with your new password. Anywhere you were signed in before has been signed out.',
              'புதிய கடவுச்சொல்லுடன் உள்நுழையுங்கள். முன்பு உள்நுழைந்திருந்த எல்லா இடங்களிலிருந்தும் வெளியேற்றப்பட்டுள்ளீர்கள்.')}</p>
            <div className="shell-actions"><button type="button" className="shell-btn shell-btn--primary" onClick={onDone}>{t('Sign in', 'உள்நுழை')}</button></div>
          </>
        )}

        {state === 'ready' && (
          <form onSubmit={submit} noValidate>
            <h1>{t('Choose a new password', 'புதிய கடவுச்சொல்லைத் தேர்வு செய்யுங்கள்')}</h1>
            <div className="shell-field">
              <label htmlFor={`${ids}-pw`}>{t('New password', 'புதிய கடவுச்சொல்')}</label>
              <div className="shell-pw">
                <input ref={field} id={`${ids}-pw`} type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={128}
                  aria-describedby={`${ids}-hint`} aria-invalid={!!error || undefined} value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button" onClick={() => setShow(v => !v)} aria-pressed={show}
                  aria-label={show ? t('Hide password', 'கடவுச்சொல்லை மறை') : t('Show password', 'கடவுச்சொல்லைக் காட்டு')}>
                  {show ? t('Hide', 'மறை') : t('Show', 'காட்டு')}
                </button>
              </div>
              <p id={`${ids}-hint`} className="shell-hint">{t('8 or more characters. A short sentence is easy to remember and hard to guess.',
                'குறைந்தது 8 எழுத்துகள். ஒரு சிறு வாக்கியம் நினைவில் வைக்க எளிது, ஊகிக்கக் கடினம்.')}</p>
            </div>
            <p className="shell-error" role="alert" hidden={!error}>{error || ''}</p>
            <div className="shell-actions">
              <button type="button" className="shell-btn" onClick={onDone} disabled={busy}>{t('Cancel', 'ரத்து செய்')}</button>
              <button type="submit" className="shell-btn shell-btn--primary" disabled={busy}>
                {busy ? t('Saving…', 'சேமிக்கப்படுகிறது…') : t('Set password', 'கடவுச்சொல்லை அமை')}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  )
}
