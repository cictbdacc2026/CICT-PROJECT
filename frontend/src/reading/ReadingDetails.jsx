import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { changeReading, forgetReadingPhoto, readingPhoto } from '../auth'

// A saved reading's own details: a title, where the inscription is (temple,
// village, district), and the reader's notes. Shown as a short line; "Add a
// title and place" (or Edit) opens a small form in place. Saved to the
// account (PATCH /auth/readings/{id}); the search of readings finds them.

const LOOKS = {
  wsp: {
    wrap: 'wsp-details', line: 'wsp-details-line', title: 'wsp-details-title', place: 'wsp-details-place', notes: 'wsp-details-notes',
    link: 'wsp-link', form: 'wsp-details-form', field: 'wsp-field', hint: 'wsp-field-hint', error: 'wsp-details-error',
    actions: 'wsp-details-actions', btn: 'wsp-btn wsp-btn--small', primary: 'wsp-btn wsp-btn--primary wsp-btn--small',
  },
  m: {
    wrap: 'm-details', line: 'm-details-line', title: 'm-details-title', place: 'm-details-place', notes: 'm-details-notes',
    link: 'm-link', form: 'm-details-form', field: 'm-field', hint: 'm-field-hint', error: 'm-acct-error',
    actions: 'm-acct-actions', btn: 'm-btn m-btn--grow', primary: 'm-btn m-btn--primary m-btn--grow',
  },
}

const Pin = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 17.5s5.5-5.2 5.5-9.3a5.5 5.5 0 0 0-11 0c0 4.1 5.5 9.3 5.5 9.3z" /><circle cx="10" cy="8.2" r="2" /></svg>
)

/** id: the saved reading; value: { title, place, notes }; onSaved(row): the reading as saved */
export default function ReadingDetails({ id, value, onSaved, look = 'wsp', compact = false }) {
  const { t } = useLang()
  const L = LOOKS[look]
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(value)
  const [state, setState] = useState({ busy: false, error: '' })
  const first = useRef(null)
  const opener = useRef(null)
  useEffect(() => { if (open) first.current?.focus() }, [open])
  if (!id) return null
  const { title, place, notes } = value
  const empty = !title && !place && !notes

  const begin = () => { setForm({ title: title || '', place: place || '', notes: notes || '' }); setState({ busy: false, error: '' }); setOpen(true) }
  const close = () => { setOpen(false); requestAnimationFrame(() => opener.current?.focus()) }
  const save = e => {
    e.preventDefault()
    if (state.busy) return
    setState({ busy: true, error: '' })
    changeReading(id, { title: form.title, place: form.place, notes: form.notes })
      .then(row => { onSaved?.(row); setState({ busy: false, error: '' }); close() })
      .catch(err => setState({ busy: false, error: err?.message || t('Could not save. Please try again.', 'சேமிக்க முடியவில்லை. மீண்டும் முயலுங்கள்.') }))
  }
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }))

  if (open) {
    return (
      <form className={L.form} onSubmit={save} aria-label={t('Details of this reading', 'இந்த முடிவின் விவரங்கள்')}>
        <div className={L.field}>
          <label htmlFor={`${uid}-t`}>{t('Title', 'தலைப்பு')}</label>
          <input id={`${uid}-t`} ref={first} value={form.title} onChange={set('title')} maxLength={120} autoComplete="off"
            placeholder={t('For example: Gift of land to the village', 'எ.கா.: ஊருக்கு நிலக்கொடை')} />
        </div>
        <div className={L.field}>
          <label htmlFor={`${uid}-p`}>{t('Place', 'இடம்')}</label>
          <input id={`${uid}-p`} value={form.place} onChange={set('place')} maxLength={160} autoComplete="off"
            aria-describedby={`${uid}-ph`} placeholder={t('Temple, village, district', 'கோயில், ஊர், மாவட்டம்')} />
          <p id={`${uid}-ph`} className={L.hint}>{t('Where the inscription is: the temple or site, the village or town, and the district.', 'கல்வெட்டு உள்ள இடம்: கோயில் அல்லது தலம், ஊர், மாவட்டம்.')}</p>
        </div>
        <div className={L.field}>
          <label htmlFor={`${uid}-n`}>{t('Notes', 'குறிப்புகள்')}</label>
          <textarea id={`${uid}-n`} value={form.notes} onChange={set('notes')} maxLength={4000} rows={3}
            placeholder={t('Which wall, which course of stone, who was with you…', 'எந்தச் சுவர், எந்த வரிசைக் கல், உடன் இருந்தவர்கள்…')} />
        </div>
        {state.error && <p className={L.error} role="alert">{state.error}</p>}
        <div className={L.actions}>
          <button type="button" className={L.btn} onClick={close} disabled={state.busy}>{t('Cancel', 'ரத்து செய்')}</button>
          <button type="submit" className={L.primary} disabled={state.busy}>{state.busy ? t('Saving…', 'சேமிக்கிறது…') : t('Save', 'சேமி')}</button>
        </div>
      </form>
    )
  }

  return (
    <div className={L.wrap}>
      {!empty && (
        <div className={L.line}>
          {title && !compact && <p className={L.title}>{title}</p>}
          {place && <p className={L.place}><Pin />{place}</p>}
          {notes && <p className={L.notes}>{notes}</p>}
        </div>
      )}
      <button type="button" ref={opener} className={L.link} onClick={begin}>
        {empty ? t('Add a title, place or notes', 'தலைப்பு, இடம், குறிப்பு சேர்') : t('Edit details', 'விவரங்களைத் திருத்து')}
      </button>
    </div>
  )
}

/** The small copy of the photo kept with a saved reading, fetched when it comes into view. */
export function SavedPhoto({ id, className, alt = '' }) {
  const [src, setSrc] = useState(null)
  const box = useRef(null)
  useEffect(() => {
    let alive = true
    const el = box.current
    const load = () => readingPhoto(id).then(u => { if (alive) setSrc(u) }, () => {})
    if (!el || typeof IntersectionObserver === 'undefined') { load(); return () => { alive = false } }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); load() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => { alive = false; io.disconnect() }
  }, [id])
  return (
    <span ref={box} className={`${className}${src ? ' is-loaded' : ''}`}>
      {src && <img src={src} alt={alt} decoding="async" />}
    </span>
  )
}

/** Deleting the kept photo (the reading stays), asked first. */
export function ForgetPhoto({ id, onGone, look = 'wsp' }) {
  const { t } = useLang()
  const [phase, setPhase] = useState('idle')
  const cls = look === 'wsp'
    ? { link: 'wsp-link wsp-link--danger', btn: 'wsp-btn wsp-btn--small', danger: 'wsp-btn wsp-btn--small wsp-btn--danger', row: 'wsp-photo-forget' }
    : { link: 'm-link m-link--danger', btn: 'm-btn m-btn--small', danger: 'm-btn m-btn--small m-btn--danger-solid', row: 'm-photo-forget' }
  if (phase === 'idle' || phase === 'failed') {
    return (
      <span className={cls.row}>
        <button type="button" className={cls.link} onClick={() => setPhase('ask')}>{t('Delete the photo', 'படத்தை நீக்கு')}</button>
        {phase === 'failed' && <span role="alert">{t('Could not delete it. Try again.', 'நீக்க முடியவில்லை. மீண்டும் முயலுங்கள்.')}</span>}
      </span>
    )
  }
  return (
    <span className={cls.row} role="group" aria-label={t('Delete the photo?', 'படத்தை நீக்கவா?')}>
      <span>{t('Delete the photo? The reading stays.', 'படத்தை நீக்கவா? முடிவு அப்படியே இருக்கும்.')}</span>
      <button type="button" className={cls.btn} onClick={() => setPhase('idle')} disabled={phase === 'busy'}>{t('Keep it', 'வைத்திரு')}</button>
      <button type="button" className={cls.danger} disabled={phase === 'busy'}
        onClick={() => { setPhase('busy'); forgetReadingPhoto(id).then(() => onGone?.(), () => setPhase('failed')) }}>{t('Delete', 'நீக்கு')}</button>
    </span>
  )
}
