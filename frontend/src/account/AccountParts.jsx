import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../i18n'
import {
  changePassword, deleteAccount, exportMyData, getSession, onSessionChange, signOutEverywhere,
  twoStepDisable, twoStepEnable, twoStepSetup,
} from '../auth'
import { SITE } from '../site'
import { LEGAL } from './legal'
import GoogleButton from './GoogleButton'

// What a signed-in visitor can do with their own account, written once for
// both sites. Each part takes a `look`: the class names of the site it sits
// in (the temple site's account dialog, or the phone site's Account tab), so
// the behaviour is the same everywhere and only the styling differs.
//
//   look = { form, field, hint, error, actions, btn, primary, danger, quiet, ok, pw, pwShow, lede }
//
// An account made with Google has no password until its owner sets one
// (user.has_password false): its serious changes are confirmed with Google.

export { LEGAL }

export function useSession() {
  const [s, setS] = useState(getSession)
  useEffect(() => onSessionChange(setS), [])
  return s
}

function PasswordInput({ look, id, value, onChange, autoComplete, invalid, describedBy, autoFocus }) {
  const { t } = useLang()
  const [show, setShow] = useState(false)
  return (
    <div className={look.pw}>
      <input id={id} type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)}
        autoComplete={autoComplete} maxLength={128} spellCheck={false} autoCapitalize="none"
        aria-invalid={invalid || undefined} aria-describedby={describedBy} autoFocus={autoFocus} />
      <button type="button" className={look.pwShow} onClick={() => setShow(v => !v)} aria-pressed={show}
        aria-label={show ? t('Hide password', 'கடவுச்சொல்லை மறை') : t('Show password', 'கடவுச்சொல்லைக் காட்டு')}>
        {show ? t('Hide', 'மறை') : t('Show', 'காட்டு')}
      </button>
    </div>
  )
}

// no password: the account was made with Google (sessions from before this was known have one)
export const withoutPassword = user => user?.has_password === false

// For an account without a password: Google's button, to confirm who is
// asking. Its token goes to the server with the change, which checks that it
// is fresh and from the Google account joined to this one.
function GoogleConfirm({ look, credential, onCredential }) {
  const { t } = useLang()
  if (credential) {
    return (
      <p className={look.ok} role="status">
        {t('Confirmed with Google.', 'Google மூலம் உறுதிசெய்யப்பட்டது.')}
      </p>
    )
  }
  return (
    <div className={look.field}>
      <p className={look.hint}>{t('This account signs in with Google and has no password. Confirm with Google to go on.',
        'இந்தக் கணக்கு Google மூலம் உள்நுழைகிறது; இதற்குக் கடவுச்சொல் இல்லை. தொடர Google மூலம் உறுதிசெய்யுங்கள்.')}</p>
      <GoogleButton onCredential={onCredential} text="continue_with" className={look.google || 'g-signin'}
        fallback={<p className={look.error}>{t('Google sign-in is not available just now. Use “Forgot password?” on the sign-in screen to set a password, or ask an administrator.',
          'Google உள்நுழைவு இப்போது கிடைக்கவில்லை. கடவுச்சொல் அமைக்க உள்நுழைவுத் திரையில் “கடவுச்சொல் மறந்ததா?” என்பதைப் பயன்படுத்துங்கள், அல்லது ஒரு நிர்வாகியைக் கேளுங்கள்.')}</p>} />
    </div>
  )
}

function ErrorLine({ look, id, error }) {
  // always in the page, so a screen reader hears the message the moment it appears
  return <p id={id} className={look.error} role="alert" hidden={!error}>{error || ''}</p>
}

// ── A new password ──────────────────────────────────────────────────────────

export function ChangePassword({ look }) {
  const { t } = useLang()
  const ids = useId()
  const user = useSession()?.user
  const first = withoutPassword(user) // setting a first password
  const [current, setCurrent] = useState('')
  const [google, setGoogle] = useState(null)
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)
  const submit = async e => {
    e.preventDefault()
    if (busy) return
    setError(null); setDone(false)
    if (first && !google) return setError(t('Confirm with Google first.', 'முதலில் Google மூலம் உறுதிசெய்யுங்கள்.'))
    if (!first && !current) return setError(t('Enter your present password.', 'இப்போதைய கடவுச்சொல்லை உள்ளிடுங்கள்.'))
    if (next.length < 8) return setError(t('The new password needs at least 8 characters.', 'புதிய கடவுச்சொல்லில் குறைந்தது 8 எழுத்துகள் வேண்டும்.'))
    setBusy(true)
    try {
      await changePassword(current, next, first ? google : undefined)
      setCurrent(''); setNext(''); setGoogle(null); setDone(true)
    } catch (err) {
      setError(err.message)
      if (first) setGoogle(null) // a Google confirmation is used once
    }
    setBusy(false)
  }
  return (
    <form className={look.form} onSubmit={submit} noValidate>
      {first ? (
        <GoogleConfirm look={look} credential={google} onCredential={c => { setGoogle(c); setError(null) }} />
      ) : (
        <div className={look.field}>
          <label htmlFor={`${ids}-cur`}>{t('Present password', 'இப்போதைய கடவுச்சொல்')}</label>
          <PasswordInput look={look} id={`${ids}-cur`} value={current} onChange={setCurrent} autoComplete="current-password" />
        </div>
      )}
      <div className={look.field}>
        <label htmlFor={`${ids}-new`}>{first ? t('A password for this account', 'இந்தக் கணக்கிற்கு ஒரு கடவுச்சொல்') : t('New password', 'புதிய கடவுச்சொல்')}</label>
        <PasswordInput look={look} id={`${ids}-new`} value={next} onChange={setNext} autoComplete="new-password" describedBy={`${ids}-hint`} />
        <p id={`${ids}-hint`} className={look.hint}>{t('8 or more characters. Every other device you are signed in on is signed out.',
          'குறைந்தது 8 எழுத்துகள். நீங்கள் உள்நுழைந்துள்ள மற்ற எல்லாச் சாதனங்களிலிருந்தும் வெளியேற்றப்படுவீர்கள்.')}</p>
      </div>
      <ErrorLine look={look} error={error} />
      <p className={look.ok} role="status">{!done ? '' : user?.google
        ? t('Password saved. You can sign in with it, or with Google.', 'கடவுச்சொல் சேமிக்கப்பட்டது. இனி இதைக் கொண்டோ Google மூலமோ உள்நுழையலாம்.')
        : t('Password changed.', 'கடவுச்சொல் மாற்றப்பட்டது.')}</p>
      <div className={look.actions}>
        <button type="submit" className={look.primary} disabled={busy}>
          {busy ? t('Saving…', 'சேமிக்கப்படுகிறது…') : first ? t('Set password', 'கடவுச்சொல்லை அமை') : t('Change password', 'கடவுச்சொல்லை மாற்று')}
        </button>
      </div>
    </form>
  )
}

// ── Your data: download, sign out everywhere ────────────────────────────────

const line = '─'.repeat(40)
function asText(data, lang) {
  const when = iso => { try { return new Date(iso).toLocaleString(lang === 'ta' ? 'ta-IN' : 'en-GB') } catch { return iso } }
  const out = [
    `${SITE.portal.en} · ${SITE.portal.ta}`,
    `${SITE.institution.en}`,
    '',
    `Exported / ஏற்றுமதி: ${when(data.exported_at)}`,
    `Account / கணக்கு: ${data.account.name} <${data.account.email}>`,
    `Joined / இணைந்தது: ${when(data.account.created_at)}`,
    '',
    `Readings / வாசிப்புகள் (${data.readings.length})`,
    line,
  ]
  data.readings.forEach((r, i) => {
    out.push(`${i + 1}. ${when(r.created_at)}${r.filename ? ` · ${r.filename}` : ''}`)
    if (r.reading) out.push(`   As read / படித்தது: ${r.reading}`)
    if (r.modern_tamil) out.push(`   Modern Tamil / இன்றைய தமிழ்: ${r.modern_tamil}`)
    if (r.meaning_ta) out.push(`   Meaning in everyday Tamil / எளிய தமிழில் பொருள்: ${r.meaning_ta}`)
    if (r.english) out.push(`   English / ஆங்கிலம்: ${r.english}`)
    out.push('')
  })
  if (data.reports?.length) {
    out.push(`Reports sent / அனுப்பிய புகார்கள் (${data.reports.length})`, line)
    data.reports.forEach((r, i) => out.push(`${i + 1}. ${when(r.created_at)} · ${r.kind} · ${r.status}`, `   ${r.message}`, ''))
  }
  out.push(line, 'A machine reading. Have it checked by an epigraphist before you cite it.',
    'இது மென்பொருள் தந்த முடிவு. மேற்கோள் காட்டும் முன் ஒரு கல்வெட்டு அறிஞரிடம் சரிபார்த்துக்கொள்ளுங்கள்.')
  return out.join('\n')
}

function save(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function DownloadData({ look }) {
  const { t, lang } = useLang()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const run = async kind => {
    setBusy(kind); setError(null); setDone(null)
    try {
      const data = await exportMyData()
      const day = new Date().toISOString().slice(0, 10)
      if (kind === 'json') save(`inscription-readings-${day}.json`, JSON.stringify(data, null, 2), 'application/json')
      else save(`inscription-readings-${day}.txt`, '﻿' + asText(data, lang), 'text/plain;charset=utf-8')
      setDone(t(`Downloaded ${data.readings.length} reading${data.readings.length === 1 ? '' : 's'}.`, `${data.readings.length} வாசிப்புகள் பதிவிறக்கப்பட்டன.`))
    } catch (err) {
      setError(err.message)
    }
    setBusy(null)
  }
  return (
    <div className={look.form}>
      <p className={look.lede}>{t('Everything kept for your account: every reading, with its Tamil and English.',
        'உங்கள் கணக்கில் சேமிக்கப்பட்ட அனைத்தும்: ஒவ்வொரு வாசிப்பும், அதன் தமிழும் ஆங்கிலமும்.')}</p>
      <ErrorLine look={look} error={error} />
      <p className={look.ok} role="status">{done || ''}</p>
      <div className={look.actions}>
        <button type="button" className={look.btn} onClick={() => run('json')} disabled={!!busy}>
          {busy === 'json' ? t('Preparing…', 'தயாராகிறது…') : t('As data (JSON)', 'தரவாக (JSON)')}
        </button>
        <button type="button" className={look.primary} onClick={() => run('text')} disabled={!!busy}>
          {busy === 'text' ? t('Preparing…', 'தயாராகிறது…') : t('Download my readings', 'என் வாசிப்புகளைப் பதிவிறக்கு')}
        </button>
      </div>
    </div>
  )
}

export function SignOutEverywhere({ look }) {
  const { t } = useLang()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const go = async () => {
    setBusy(true); setError(null)
    try { await signOutEverywhere() } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <div className={look.form}>
      <p className={look.lede}>{t('Lost a phone, or signed in on a shared computer? End every session, this one too.',
        'கைபேசி தொலைந்ததா, அல்லது பொதுக் கணினியில் உள்நுழைந்தீர்களா? இது உட்பட எல்லா இடங்களிலிருந்தும் வெளியேறுங்கள்.')}</p>
      <ErrorLine look={look} error={error} />
      <div className={look.actions}>
        {asking && <button type="button" className={look.btn} onClick={() => setAsking(false)} disabled={busy}>{t('Cancel', 'ரத்து செய்')}</button>}
        <button type="button" className={asking ? look.primary : look.btn} onClick={asking ? go : () => setAsking(true)} disabled={busy}>
          {busy ? t('Signing out…', 'வெளியேறுகிறது…') : asking ? t('Yes, sign out everywhere', 'ஆம், எல்லா இடங்களிலிருந்தும் வெளியேறு') : t('Sign out everywhere', 'எல்லா இடங்களிலிருந்தும் வெளியேறு')}
        </button>
      </div>
    </div>
  )
}

// ── Delete the account ──────────────────────────────────────────────────────

export function DeleteAccount({ look }) {
  const { t } = useLang()
  const ids = useId()
  const noPassword = withoutPassword(useSession()?.user)
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [google, setGoogle] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const opener = useRef(null)
  const submit = async e => {
    e.preventDefault()
    if (busy) return
    if (noPassword && !google) return setError(t('Confirm with Google first.', 'முதலில் Google மூலம் உறுதிசெய்யுங்கள்.'))
    if (!noPassword && !password) return setError(t('Enter your password to confirm.', 'உறுதிசெய்ய உங்கள் கடவுச்சொல்லை உள்ளிடுங்கள்.'))
    setBusy(true); setError(null)
    try {
      await deleteAccount(password, noPassword ? google : undefined) // the session ends: the site returns to its sign-in
    } catch (err) {
      setError(err.message)
      setGoogle(null)
      setBusy(false)
    }
  }
  const close = () => { setOpen(false); setPassword(''); setGoogle(null); setError(null); requestAnimationFrame(() => opener.current?.focus()) }
  if (!open) {
    return (
      <div className={look.form}>
        <p className={look.lede}>{t('Your account and everything kept in it are deleted for good.',
          'உங்கள் கணக்கும் அதில் உள்ள அனைத்தும் நிரந்தரமாக நீக்கப்படும்.')}</p>
        <div className={look.actions}>
          <button ref={opener} type="button" className={look.dangerQuiet || look.btn} onClick={() => setOpen(true)}>{t('Delete my account…', 'என் கணக்கை நீக்கு…')}</button>
        </div>
      </div>
    )
  }
  return (
    <form className={`${look.form} ${look.dangerBox || ''}`} onSubmit={submit} noValidate>
      <p className={look.lede}><strong>{t('This cannot be undone.', 'இதைத் திரும்பப் பெற முடியாது.')}</strong>{' '}
        {t('Your account, every saved reading and any reports you sent are deleted at once. Download your readings first if you want to keep them.',
          'உங்கள் கணக்கு, சேமித்த ஒவ்வொரு வாசிப்பும், நீங்கள் அனுப்பிய புகார்களும் உடனே நீக்கப்படும். வாசிப்புகளை வைத்திருக்க விரும்பினால் முதலில் பதிவிறக்குங்கள்.')}</p>
      {noPassword ? (
        <GoogleConfirm look={look} credential={google} onCredential={c => { setGoogle(c); setError(null) }} />
      ) : (
        <div className={look.field}>
          <label htmlFor={`${ids}-pw`}>{t('Your password, to confirm', 'உறுதிசெய்ய உங்கள் கடவுச்சொல்')}</label>
          <PasswordInput look={look} id={`${ids}-pw`} value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
        </div>
      )}
      <ErrorLine look={look} error={error} />
      <div className={look.actions}>
        <button type="button" className={look.btn} onClick={close} disabled={busy}>{t('Keep my account', 'கணக்கை வைத்திரு')}</button>
        <button type="submit" className={look.danger} disabled={busy}>
          {busy ? t('Deleting…', 'நீக்கப்படுகிறது…') : t('Delete for good', 'நிரந்தரமாக நீக்கு')}
        </button>
      </div>
    </form>
  )
}

// ── Two-step sign-in (any account; recommended for administrators) ───────────────────────────────────────

const svgSrc = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
const grouped = secret => secret.replace(/(.{4})/g, '$1 ').trim()

export function TwoStep({ look }) {
  const { t } = useLang()
  const ids = useId()
  const session = useSession()
  const on = !!session?.user?.two_factor
  const noPassword = withoutPassword(session?.user)
  const [google, setGoogle] = useState(null)
  const [stage, setStage] = useState('idle') // idle | setup | codes | off
  const [setup, setSetup] = useState(null)
  const [codes, setCodes] = useState(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const reset = () => { setStage('idle'); setSetup(null); setCode(''); setPassword(''); setGoogle(null); setError(null) }

  const begin = async () => {
    setBusy(true); setError(null)
    try { setSetup(await twoStepSetup()); setStage('setup') } catch (err) { setError(err.message) }
    setBusy(false)
  }
  const enable = async e => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError(null)
    try {
      const d = await twoStepEnable(code)
      setCodes(d.recovery_codes); setStage('codes'); setCode('')
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  const disable = async e => {
    e.preventDefault()
    if (busy) return
    if (noPassword && !google) { setError(t('Confirm with Google first.', 'முதலில் Google மூலம் உறுதிசெய்யுங்கள்.')); return }
    setBusy(true); setError(null)
    try { await twoStepDisable(password, code, noPassword ? google : undefined); reset() } catch (err) { setError(err.message); setGoogle(null) }
    setBusy(false)
  }
  const codeField = (
    <div className={look.field}>
      <label htmlFor={`${ids}-code`}>{stage === 'off'
        ? t('A code from the app, or a recovery code', 'செயலியின் குறியீடு, அல்லது மீட்புக் குறியீடு')
        : t('The 6-digit code the app shows', 'செயலி காட்டும் 6 இலக்கக் குறியீடு')}</label>
      <input id={`${ids}-code`} className={look.codeInput} value={code} onChange={e => setCode(e.target.value)} autoComplete="one-time-code"
        inputMode={stage === 'off' ? 'text' : 'numeric'} maxLength={20} spellCheck={false} autoCapitalize="none" />
    </div>
  )

  if (stage === 'codes' && codes) {
    const text = codes.join('\n')
    return (
      <div className={look.form}>
        <p className={look.ok} role="status">{t('Two-step sign-in is on.', 'இரண்டு-படி உள்நுழைவு இயக்கத்தில் உள்ளது.')}</p>
        <p className={look.lede}>{t('Keep these recovery codes somewhere safe, away from your phone. Each one signs you in once if the phone is lost. They are not shown again.',
          'இந்த மீட்புக் குறியீடுகளைக் கைபேசியிலிருந்து தனியாகப் பாதுகாப்பான இடத்தில் வையுங்கள். கைபேசி தொலைந்தால், ஒவ்வொன்றும் ஒரு முறை உள்நுழைய உதவும். இவை மீண்டும் காட்டப்படாது.')}</p>
        <ol className={look.codes}>{codes.map(c => <li key={c}><code>{c}</code></li>)}</ol>
        <div className={look.actions}>
          <button type="button" className={look.btn} onClick={() => navigator.clipboard?.writeText(text).catch(() => {})}>{t('Copy', 'நகலெடு')}</button>
          <button type="button" className={look.btn} onClick={() => save('recovery-codes.txt', `${SITE.portal.en}\n${session?.user?.email || ''}\n\n${text}\n`, 'text/plain;charset=utf-8')}>{t('Download', 'பதிவிறக்கு')}</button>
          <button type="button" className={look.primary} onClick={() => { setCodes(null); reset() }}>{t('I have saved them', 'சேமித்துவிட்டேன்')}</button>
        </div>
      </div>
    )
  }

  if (stage === 'setup' && setup) {
    return (
      <form className={look.form} onSubmit={enable} noValidate>
        <ol className={look.steps}>
          <li>{t('Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Aegis…).', 'உங்கள் கைபேசியில் ஓர் அங்கீகாரச் செயலியைத் திறங்கள் (Google Authenticator, Microsoft Authenticator, Aegis…).')}</li>
          <li>{t('Scan this code with it, or type in the key below.', 'இந்தக் குறியீட்டை அதில் வருடுங்கள், அல்லது கீழுள்ள சாவியைத் தட்டச்சு செய்யுங்கள்.')}</li>
          <li>{t('Enter the 6-digit code it then shows.', 'பிறகு அது காட்டும் 6 இலக்கக் குறியீட்டை உள்ளிடுங்கள்.')}</li>
        </ol>
        <div className={look.qrRow}>
          {setup.qr_svg && <img className={look.qr} src={svgSrc(setup.qr_svg)} width="180" height="180" alt={t('QR code for your authenticator app', 'அங்கீகாரச் செயலிக்கான QR குறியீடு')} />}
          <div>
            <p className={look.hint}>{t('Key', 'சாவி')}</p>
            <p className={look.secret}><code>{grouped(setup.secret)}</code></p>
            <a className={look.link} href={setup.uri}>{t('Open in an authenticator app on this device', 'இந்தச் சாதனத்தில் உள்ள அங்கீகாரச் செயலியில் திற')}</a>
          </div>
        </div>
        {codeField}
        <ErrorLine look={look} error={error} />
        <div className={look.actions}>
          <button type="button" className={look.btn} onClick={reset} disabled={busy}>{t('Cancel', 'ரத்து செய்')}</button>
          <button type="submit" className={look.primary} disabled={busy || code.replace(/\D/g, '').length !== 6}>{busy ? t('Checking…', 'சரிபார்க்கிறது…') : t('Turn on', 'இயக்கு')}</button>
        </div>
      </form>
    )
  }

  if (stage === 'off') {
    return (
      <form className={look.form} onSubmit={disable} noValidate>
        {noPassword ? (
          <GoogleConfirm look={look} credential={google} onCredential={c => { setGoogle(c); setError(null) }} />
        ) : (
          <div className={look.field}>
            <label htmlFor={`${ids}-pw`}>{t('Your password', 'உங்கள் கடவுச்சொல்')}</label>
            <PasswordInput look={look} id={`${ids}-pw`} value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
          </div>
        )}
        {codeField}
        <ErrorLine look={look} error={error} />
        <div className={look.actions}>
          <button type="button" className={look.btn} onClick={reset} disabled={busy}>{t('Keep it on', 'இயக்கத்திலேயே வை')}</button>
          <button type="submit" className={look.danger} disabled={busy}>{busy ? t('Turning off…', 'நிறுத்தப்படுகிறது…') : t('Turn off', 'நிறுத்து')}</button>
        </div>
      </form>
    )
  }

  return (
    <div className={look.form}>
      <p className={look.lede}>{on
        ? t('On. Each sign-in asks for a code from the authenticator app on your phone as well as your password.',
          'இயக்கத்தில் உள்ளது. ஒவ்வொரு உள்நுழைவிலும் கடவுச்சொல்லுடன் உங்கள் கைபேசியின் அங்கீகாரச் செயலியின் குறியீடும் கேட்கப்படும்.')
        : t('Off. With it on, a stolen password is not enough to sign in: each sign-in also asks for a code from an app on your phone.',
          'நிறுத்தத்தில் உள்ளது. இயக்கினால், திருடப்பட்ட கடவுச்சொல் மட்டும் போதாது: ஒவ்வொரு உள்நுழைவிலும் உங்கள் கைபேசிச் செயலியின் குறியீடும் கேட்கப்படும்.')
          + (!on && session?.user?.role === 'admin' ? t(' Recommended for administrators.', ' நிர்வாகிகளுக்குப் பரிந்துரைக்கப்படுகிறது.') : '')}</p>
      <ErrorLine look={look} error={error} />
      <div className={look.actions}>
        {on
          ? <button type="button" className={look.btn} onClick={() => { setStage('off'); setError(null) }}>{t('Turn off…', 'நிறுத்து…')}</button>
          : <button type="button" className={look.primary} onClick={begin} disabled={busy}>{busy ? t('Starting…', 'தொடங்குகிறது…') : t('Set up two-step sign-in', 'இரண்டு-படி உள்நுழைவை அமை')}</button>}
      </div>
    </div>
  )
}

export function LegalLinks({ className, linkClass }) {
  const { t } = useLang()
  return (
    <p className={className}>
      <a className={linkClass} href={LEGAL.privacy} target="_blank" rel="noopener">{t('Privacy notice', 'தனியுரிமை அறிவிப்பு')}</a>
      <span aria-hidden="true"> · </span>
      <a className={linkClass} href={LEGAL.terms} target="_blank" rel="noopener">{t('Terms of use', 'பயன்பாட்டு விதிமுறைகள்')}</a>
    </p>
  )
}
