import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { deleteReading } from '../auth'

// Deleting a saved reading, shared by the workspace's list (SavedReadings) and
// the phone site's (ReadingsTab). It is asked first, in place: the entry's
// Delete button becomes the question, with Keep it and Delete. Once the server
// has let the reading go (or it had gone already), the entry fades and the
// list takes it off.

const LEAVE_MS = 220
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** One entry's side: idle → ask → busy → gone (or failed, to try again or keep). */
export function useDeleteReading(id, onDeleted) {
  const [phase, setPhase] = useState('idle')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const gone = () => {
    if (!alive.current) return
    setPhase('gone')
    setTimeout(() => onDeleted(id), reducedMotion() ? 0 : LEAVE_MS)
  }
  return {
    phase,
    ask: () => setPhase('ask'),
    keep: () => { if (phase !== 'busy') setPhase('idle') },
    confirm: () => {
      if (phase === 'busy' || phase === 'gone') return
      setPhase('busy')
      deleteReading(id).then(gone, e => {
        if (e?.status === 404) gone()
        else if (alive.current) setPhase('failed')
      })
    },
  }
}

/** The list's side: says the reading went (to screen readers), and puts focus
 *  on the entry that moves up into its place, or on the heading when none is
 *  left, so a keyboard user is not dropped at the top of the page. `shown` is
 *  the list as drawn. */
export function useListDeletes(shown, message) {
  const items = useRef(new Map())
  const heading = useRef(null)
  const pending = useRef(null)
  const latest = useRef(shown)
  latest.current = shown
  const [note, setNote] = useState({ text: '', n: 0 })
  useEffect(() => {
    const target = pending.current
    if (target == null) return
    pending.current = null
    const el = target === 'heading' ? heading.current : items.current.get(target)
    el?.focus({ preventScroll: true })
  }, [shown])
  const leaving = useCallback(id => {
    const list = latest.current
    const i = list.findIndex(r => r.id === id)
    const next = list[i + 1] || list[i - 1]
    pending.current = next ? next.id : 'heading'
    setNote(n => ({ text: message, n: n.n + 1 }))
  }, [message])
  return {
    heading,
    leaving,
    // the same words twice in a row are still read out: they differ by a space
    note: note.text + (note.n % 2 ? ' ' : ''),
    itemRef: id => el => { if (el) items.current.set(id, el); else items.current.delete(id) },
  }
}

const Trash = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M4.5 7h15M9.5 7V5.2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7M6.6 7l.85 11.5A1.6 1.6 0 0 0 9.05 20h5.9a1.6 1.6 0 0 0 1.6-1.5L17.4 7M10.3 10.6v5.8M13.7 10.6v5.8" />
  </svg>
)

/** The control itself. `look` names each part's classes, for each site's own styles. */
export default function DeleteReading({ del, look }) {
  const { t } = useLang()
  const { phase, ask, keep, confirm } = del
  const qid = useId()
  const askBtn = useRef(null)
  const keepBtn = useRef(null)
  // focus follows the question: to "Keep it" as it is asked (the safe answer),
  // and back to "Delete" when it is put away
  const was = useRef(phase)
  useEffect(() => {
    if (was.current === 'idle' && phase === 'ask') keepBtn.current?.focus()
    else if ((was.current === 'ask' || was.current === 'failed') && phase === 'idle') askBtn.current?.focus()
    was.current = phase
  }, [phase])

  if (phase === 'idle' || phase === 'gone') {
    return (
      <div className={look.row}>
        <button ref={askBtn} type="button" className={look.ask} onClick={ask}>
          <Trash className={look.icon} />{t('Delete', 'நீக்கு')}
        </button>
      </div>
    )
  }
  const busy = phase === 'busy'
  return (
    <div className={`${look.row} is-asking`} role="group" aria-labelledby={qid}>
      <p id={qid} className={look.question}>
        {phase === 'failed'
          ? <span role="alert">{t('It could not be deleted. Check your connection, then try again.', 'நீக்க முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயலுங்கள்.')}</span>
          : t('Delete this reading? It cannot be brought back.', 'இந்த முடிவை நீக்கவா? பிறகு மீட்க முடியாது.')}
      </p>
      <div className={look.actions}>
        <button ref={keepBtn} type="button" className={look.keep} onClick={keep} aria-disabled={busy || undefined}>
          {t('Keep it', 'நீக்க வேண்டாம்')}
        </button>
        <button type="button" className={look.confirm} onClick={confirm} aria-disabled={busy || undefined}>
          <Trash className={look.icon} />
          {busy ? t('Deleting…', 'நீக்குகிறது…') : phase === 'failed' ? t('Try again', 'மீண்டும் முயல்க') : t('Delete', 'நீக்கு')}
        </button>
      </div>
    </div>
  )
}
