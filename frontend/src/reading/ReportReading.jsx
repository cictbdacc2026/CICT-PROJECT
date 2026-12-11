import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { sendReport } from '../auth'

// "This reading is wrong": under a reading, a visitor can say what looks
// wrong. The report goes to the administrators (pages/AdminReports.jsx) with
// the reading itself, so they can correct the model's memory or its data.
// Written once for both sites; `look` holds the class names of the site.
//
//   look = { wrap, open, form, kinds, kind, field, hint, error, ok, actions, btn, primary }

const MAX = 2000

export default function ReportReading({ result, look }) {
  const { t } = useLang()
  const ids = useId()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('letters')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(false)
  const opener = useRef(null)
  const area = useRef(null)
  const thanks = useRef(null)

  useEffect(() => { if (open) area.current?.focus() }, [open])
  useEffect(() => { if (sent) thanks.current?.focus() }, [sent])

  const kinds = [
    ['letters', t('Letters read wrong', 'எழுத்துகள் தவறாகப் படிக்கப்பட்டன')],
    ['translation', t('Meaning or translation wrong', 'பொருள் அல்லது மொழிபெயர்ப்பு தவறு')],
    ['other', t('Something else', 'வேறு ஏதாவது')],
  ]
  const close = () => { setOpen(false); setError(null); requestAnimationFrame(() => opener.current?.focus()) }
  const submit = async e => {
    e.preventDefault()
    if (busy) return
    if (!message.trim()) { setError(t('Say what looks wrong, and what it should be if you know.', 'எது தவறாகத் தெரிகிறது, தெரிந்தால் சரியானது எது என்று எழுதுங்கள்.')); area.current?.focus(); return }
    setBusy(true); setError(null)
    try {
      await sendReport({
        kind, message: message.trim().slice(0, MAX),
        filename: result?.name || null,
        reading: result?.carved || result?.raw || null,
        modern_tamil: result?.modern || null,
        english: result?.english || null,
      })
      setSent(true); setOpen(false); setMessage('')
    } catch (err) {
      setError(err.status === 429
        ? t('You have sent the most reports allowed for one day. Thank you! You can send more tomorrow.', 'ஒரு நாளுக்கான அதிகபட்ச புகார்களை அனுப்பிவிட்டீர்கள். நன்றி! நாளை மேலும் அனுப்பலாம்.')
        : err.message)
    }
    setBusy(false)
  }

  if (sent) {
    return (
      <div className={look.wrap}>
        <p ref={thanks} tabIndex={-1} className={look.ok} role="status">
          {t('Thank you. The report went to the Institute’s epigraphy team.', 'நன்றி. உங்கள் புகார் நிறுவனத்தின் கல்வெட்டுக் குழுவுக்கு அனுப்பப்பட்டது.')}
        </p>
      </div>
    )
  }
  if (!open) {
    return (
      <div className={look.wrap}>
        <button ref={opener} type="button" className={look.open} onClick={() => setOpen(true)} aria-expanded="false">
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4.5 17.5V3.5M4.5 4h9.2l-1.8 3.3 1.8 3.2H4.5" /></svg>
          {t('Report a wrong reading', 'தவறான வாசிப்பைத் தெரிவி')}
        </button>
      </div>
    )
  }
  return (
    <div className={look.wrap}>
      <form className={look.form} onSubmit={submit} noValidate aria-label={t('Report a wrong reading', 'தவறான வாசிப்பைத் தெரிவி')}>
        <fieldset className={look.kinds}>
          <legend className={look.title}>{t('What looks wrong?', 'எது தவறாகத் தெரிகிறது?')}</legend>
          {kinds.map(([value, label]) => (
            <label key={value} className={look.kind}>
              <input type="radio" name={`${ids}-kind`} value={value} checked={kind === value} onChange={() => setKind(value)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <div className={look.field}>
          <label htmlFor={`${ids}-msg`}>{t('Tell us more', 'விவரம்')}</label>
          <textarea ref={area} id={`${ids}-msg`} rows={3} maxLength={MAX} value={message} onChange={e => setMessage(e.target.value)}
            aria-describedby={`${ids}-hint`} aria-invalid={!!error || undefined} />
          <p id={`${ids}-hint`} className={look.hint}>{t('For example: in line 2 the third letter is ண, not ன.', 'எடுத்துக்காட்டாக: 2-ஆம் வரியில் மூன்றாம் எழுத்து ன அல்ல, ண.')}</p>
        </div>
        <p className={look.error} role="alert" hidden={!error}>{error || ''}</p>
        <div className={look.actions}>
          <button type="button" className={look.btn} onClick={close} disabled={busy}>{t('Cancel', 'ரத்து செய்')}</button>
          <button type="submit" className={look.primary} disabled={busy}>{busy ? t('Sending…', 'அனுப்பப்படுகிறது…') : t('Send report', 'அனுப்பு')}</button>
        </div>
      </form>
    </div>
  )
}
