import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { listReadings } from '../auth'
import { CopyButton } from '../reading/ReadingParts'
import { groupByDay, readingTexts } from '../reading/history'
import DeleteReading, { useDeleteReading, useListDeletes } from '../reading/DeleteReading'
import { ShareButton } from './ReadTab'
import { Icon } from './ui'

// Every reading the visitor has made (the last 50), newest first, grouped by
// day. Each opens in place to its full text, to copy, share or delete.

const MAX = 50 // the server sends the last 50
const LOOK = {
  row: 'm-del',
  ask: 'm-btn m-btn--small m-btn--danger',
  icon: 'm-icon',
  question: 'm-del-ask',
  actions: 'm-del-actions',
  keep: 'm-btn m-btn--grow',
  confirm: 'm-btn m-btn--grow m-btn--danger-solid',
}

function Entry({ r, when, onDeleted, summaryRef }) {
  const { t } = useLang()
  const { tamil, modern, meaning } = readingTexts(r)
  const del = useDeleteReading(r.id, onDeleted)
  return (
    <li className={del.phase === 'gone' ? 'is-leaving' : undefined}>
      <details className="m-entry">
        <summary ref={summaryRef}>
          <span className="m-entry-top">
            <span className="m-entry-time">{when}</span>
            {r.filename && <span className="m-entry-file">{r.filename}</span>}
            <Icon name="chevron" className="m-icon m-entry-chev" />
          </span>
          <span className="m-entry-ta" lang="ta">{tamil || t('(no letters read)', '(எழுத்துகள் இல்லை)')}</span>
          {r.english && <span className="m-entry-en" lang="en">{r.english}</span>}
        </summary>
        <div className="m-entry-body">
          {tamil && (
            <section>
              <header className="m-card-head"><h3>{t('As read from the stone', 'கல்லில் உள்ளபடி')}</h3><CopyButton text={tamil} label={t('Copy', 'நகலெடு')} /></header>
              <p className="m-ta-carved m-ta-carved--sm" lang="ta">{tamil}</p>
            </section>
          )}
          {modern && (
            <section>
              <header className="m-card-head"><h3>{t('In modern Tamil', 'இன்றைய தமிழில்')}</h3><CopyButton text={modern} label={t('Copy', 'நகலெடு')} /></header>
              <p className="m-ta-modern" lang="ta">{modern}</p>
            </section>
          )}
          {meaning && (
            <section>
              <header className="m-card-head"><h3>{t('Meaning, in everyday Tamil', 'எளிய தமிழில் பொருள்')}</h3><CopyButton text={meaning} label={t('Copy', 'நகலெடு')} /></header>
              <p className="m-ta-meaning" lang="ta">{meaning}</p>
            </section>
          )}
          {r.english && (
            <section>
              <header className="m-card-head"><h3>{t('In English', 'ஆங்கிலத்தில்')}</h3><CopyButton text={r.english} label={t('Copy', 'நகலெடு')} /></header>
              <p className="m-en" lang="en">{r.english}</p>
            </section>
          )}
          <div className="m-entry-foot">
            <ShareButton title={t('A Tamil inscription, read', 'படித்த தமிழ்க் கல்வெட்டு')} text={[tamil, modern, meaning, r.english].filter(Boolean).join('\n\n')} className="m-btn m-btn--small" />
            <DeleteReading del={del} look={LOOK} />
          </div>
        </div>
      </details>
    </li>
  )
}

export default function ReadingsTab({ visible, onRead }) {
  const { t, lang } = useLang()
  const [state, setState] = useState({ status: 'loading', list: [] })
  const load = useCallback(() => {
    setState(s => ({ ...s, status: s.list.length ? 'refreshing' : 'loading' }))
    listReadings()
      .then(list => setState({ status: 'done', list }))
      .catch(() => setState(s => ({ ...s, status: s.list.length ? 'done' : 'error' })))
  }, [])
  // fresh each time the tab is opened (a reading may have finished meanwhile)
  useEffect(() => { if (visible) load() }, [visible, load])
  const groups = groupByDay(state.list, t, lang)
  const { heading, leaving, note, itemRef } = useListDeletes(state.list, t('Reading deleted.', 'முடிவு நீக்கப்பட்டது.'))
  const size = useRef(0)
  size.current = state.list.length
  const onDeleted = useCallback(id => {
    const full = size.current >= MAX // older readings, past the last 50, move up into the list
    leaving(id)
    setState(s => ({ ...s, list: s.list.filter(r => r.id !== id) }))
    if (full) load()
  }, [leaving, load])

  return (
    <div className="m-pane">
      <main id="m-main" className="m-pane-main">
        <p className="m-hidden" aria-live="polite">{note}</p>
        <h1 className="m-title" ref={heading} tabIndex={-1}>{t('Your readings', 'உங்கள் முடிவுகள்')}</h1>
        <p className="m-lede">{state.list.length
          ? t(`${state.list.length === 50 ? 'Your last 50 readings' : `${state.list.length} ${state.list.length === 1 ? 'reading' : 'readings'}`}, kept in your account.`, `உங்கள் கணக்கில் ${state.list.length} முடிவுகள் சேமிக்கப்பட்டுள்ளன.`)
          : t('Every reading you make is kept here, in your account.', 'நீங்கள் படிக்கும் ஒவ்வொரு கல்வெட்டும் இங்கே, உங்கள் கணக்கில் சேமிக்கப்படும்.')}</p>

        {state.status === 'loading' && (
          <ul className="m-skeleton" aria-label={t('Loading your readings', 'உங்கள் முடிவுகள் வருகின்றன')}>
            {[0, 1, 2].map(i => <li key={i}><span /><span /><span /></li>)}
          </ul>
        )}

        {state.status === 'error' && (
          <div className="m-empty" role="alert">
            <Icon name="alert" className="m-icon m-empty-icon" />
            <p><strong>{t('Your readings could not be loaded', 'உங்கள் முடிவுகளைக் கொண்டுவர முடியவில்லை')}</strong></p>
            <p className="m-small">{t('Check your connection, then try again.', 'இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயலுங்கள்.')}</p>
            <button type="button" className="m-btn" onClick={load}>{t('Try again', 'மீண்டும் முயல்க')}</button>
          </div>
        )}

        {(state.status === 'done' || state.status === 'refreshing') && state.list.length === 0 && (
          <div className="m-empty">
            <Icon name="read" className="m-icon m-empty-icon" />
            <p><strong>{t('No readings yet', 'இன்னும் எதுவும் படிக்கவில்லை')}</strong></p>
            <p className="m-small">{t('Photograph an inscription and its reading will appear here.', 'ஒரு கல்வெட்டைப் படம் எடுங்கள்; அதன் முடிவு இங்கே தோன்றும்.')}</p>
            <button type="button" className="m-btn m-btn--primary" onClick={onRead}>{t('Read an inscription', 'கல்வெட்டைப் படியுங்கள்')}</button>
          </div>
        )}

        {groups.map(g => (
          <section key={g.key} className="m-day" aria-label={g.label}>
            <h2 className="m-day-title">{g.label}</h2>
            <ul className="m-entries">
              {g.items.map(({ r, when }) => <Entry key={r.id} r={r} when={when} onDeleted={onDeleted} summaryRef={itemRef(r.id)} />)}
            </ul>
          </section>
        ))}
      </main>
    </div>
  )
}
