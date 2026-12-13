import { useCallback, useState } from 'react'
import { useLang } from '../i18n'
import { Bilingual, CopyButton } from './ReadingParts'
import { groupByDay, readingTexts } from './history'
import DeleteReading, { useDeleteReading, useListDeletes } from './DeleteReading'
import ReadingActions from './ReadingActions'
import ReadingDetails, { ForgetPhoto, SavedPhoto } from './ReadingDetails'
import { fromSaved } from './sheet'
import { useReadingSearch } from './useReadingSearch'

// The visitor's saved readings, under the upload area of the workspace: the
// latest few, grouped by day, each opening in place to its full text, with
// its title, place and notes to add, to copy, share, print or delete. A search
// finds any reading by its title, place, notes or text; older readings come a
// page at a time. Loaded each time the workspace is open (`active`); nothing
// is shown until there is at least one reading.

const FIRST = 4
const LOOK = {
  row: 'wsp-entry-foot',
  ask: 'wsp-btn wsp-btn--small wsp-btn--quiet',
  icon: 'wsp-btn-icon',
  question: 'wsp-entry-ask',
  actions: 'wsp-entry-actions',
  keep: 'wsp-btn wsp-btn--small',
  confirm: 'wsp-btn wsp-btn--small wsp-btn--danger',
}

function Entry({ r, when, onDeleted, onChanged, summaryRef }) {
  const { t } = useLang()
  const { tamil, modern, meaning, english } = readingTexts(r)
  const del = useDeleteReading(r.id, onDeleted)
  const details = { title: r.title || '', place: r.place || '', notes: r.notes || '' }
  return (
    <li className={del.phase === 'gone' ? 'is-leaving' : undefined}>
      <details className="wsp-entry">
        <summary ref={summaryRef}>
          {r.has_photo
            ? <SavedPhoto id={r.id} className="wsp-entry-thumb" />
            : <span className="wsp-entry-time">{when}</span>}
          <span className="wsp-entry-text">
            {r.title && <span className="wsp-entry-title">{r.title}</span>}
            <span className="wsp-entry-ta" lang="ta">{tamil || t('(no letters read)', '(எழுத்துகள் இல்லை)')}</span>
            {r.place
              ? <span className="wsp-entry-place">{r.place}</span>
              : english && <span className="wsp-entry-en" lang="en">{english}</span>}
          </span>
          <span className="wsp-entry-side">
            {r.has_photo && <span className="wsp-entry-time wsp-entry-time--side">{when}</span>}
            {r.filename && <span className="wsp-entry-file" title={r.filename}>{r.filename}</span>}
            <svg className="wsp-entry-chev" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" /></svg>
          </span>
        </summary>
        <div className="wsp-entry-body">
          <ReadingDetails id={r.id} value={details} onSaved={row => onChanged(r.id, row)} />
          {r.has_photo && (
            <figure className="wsp-entry-photo">
              <SavedPhoto id={r.id} className="wsp-entry-photo-img" alt={t('The photo kept with this reading', 'இந்த முடிவுடன் வைக்கப்பட்ட படம்')} />
              <figcaption><ForgetPhoto id={r.id} onGone={() => onChanged(r.id, { has_photo: false })} /></figcaption>
            </figure>
          )}
          {tamil && (
            <section>
              <div className="wsp-pane-head"><h4>{t('Tamil, as read from the stone', 'கல்லில் உள்ளபடி')}</h4><CopyButton text={tamil} label={t('Copy', 'நகலெடு')} /></div>
              <p className="wsp-ta-carved" lang="ta">{tamil}</p>
            </section>
          )}
          {modern && (
            <section>
              <div className="wsp-pane-head"><h4>{t('In modern Tamil', 'இன்றைய தமிழில்')}</h4><CopyButton text={modern} label={t('Copy', 'நகலெடு')} /></div>
              <p className="wsp-ta-modern" lang="ta">{modern}</p>
            </section>
          )}
          {(meaning || english) && (
            <section className="wsp-entry-meaning">
              <h4 className="wsp-entry-meaning-title">{t('Meaning', 'பொருள்')}</h4>
              <Bilingual ta={meaning} en={english} />
            </section>
          )}
          <ReadingActions sheet={fromSaved(r)} />
          <DeleteReading del={del} look={LOOK} />
        </div>
      </details>
    </li>
  )
}

export function SearchBox({ value, onChange, count, searching, look = 'wsp' }) {
  const { t } = useLang()
  const id = `${look}-search`
  return (
    <div className={`${look}-search`} role="search">
      <label htmlFor={id} className={look === 'wsp' ? 'visually-hidden' : 'm-hidden'}>{t('Search your readings', 'உங்கள் முடிவுகளில் தேடு')}</label>
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="5.5" /><path d="M13 13l4.5 4.5" /></svg>
      <input id={id} type="search" value={value} onChange={e => onChange(e.target.value)} enterKeyHint="search" autoComplete="off"
        placeholder={look === 'wsp'
          ? t('Search by title, place, notes or text', 'தலைப்பு, இடம், குறிப்பு அல்லது சொல்லால் தேடு')
          : t('Title, place, notes or text', 'தலைப்பு, இடம், குறிப்பு, சொல்')} />
      {value && <span className={`${look}-search-count`} aria-live="polite">{searching ? t('Searching…', 'தேடுகிறது…') : count}</span>}
    </div>
  )
}

export default function SavedReadings({ active }) {
  const { t, lang } = useLang()
  const s = useReadingSearch(active)
  const [all, setAll] = useState(false)
  const { status, list, more, q, query } = s
  const searching = !!query
  const shown = all || searching ? list : list.slice(0, FIRST)
  const { heading, leaving, note, itemRef } = useListDeletes(shown, t('Reading deleted.', 'முடிவு நீக்கப்பட்டது.'))
  const { remove } = s
  const onDeleted = useCallback(id => { leaving(id); remove(id) }, [leaving, remove])

  // the announcement's place is kept even while there is no list, so that the
  // last reading's going is still read out
  const live = <p className="visually-hidden" aria-live="polite">{note}</p>
  if (status === 'idle' || (status === 'done' && !list.length && !searching)) return <>{live}</>
  const groups = groupByDay(shown, t, lang)
  const count = searching
    ? (list.length ? t(`${list.length}${more ? '+' : ''} found`, `${list.length}${more ? '+' : ''} கிடைத்தன`) : t('None found', 'எதுவும் கிடைக்கவில்லை'))
    : t(`${list.length}${more ? '+' : ''} kept in your account`, `உங்கள் கணக்கில் ${list.length}${more ? '+' : ''}`)

  return (<>
    {live}
    <section className="wsp-history" aria-labelledby="wsp-history-title">
      <header className="wsp-history-head">
        <h2 id="wsp-history-title" ref={heading} tabIndex={-1}>{t('Your readings', 'உங்கள் முடிவுகள்')}</h2>
        {!searching && list.length > 0 && <p>{count}</p>}
      </header>

      {(list.length >= FIRST || more || searching) && (
        <SearchBox value={q} onChange={s.setQ} count={count} searching={status === 'loading'} />
      )}

      {status === 'loading' && !list.length && (
        <ul className="wsp-history-skel" aria-label={t('Loading your readings', 'உங்கள் முடிவுகள் வருகின்றன')}>
          {[0, 1, 2].map(i => <li key={i} />)}
        </ul>
      )}

      {status === 'error' && (
        <p className="wsp-history-error" role="alert">
          {t('Your readings could not be loaded.', 'உங்கள் முடிவுகளைக் கொண்டுவர முடியவில்லை.')}{' '}
          <button type="button" className="wsp-link" onClick={s.reload}>{t('Try again', 'மீண்டும் முயல்க')}</button>
        </p>
      )}

      {searching && status === 'done' && !list.length && (
        <p className="wsp-history-none">{t(`No reading has “${query}” in its title, place, notes or text.`, `“${query}” என்பது எந்த முடிவின் தலைப்பு, இடம், குறிப்பு அல்லது உரையிலும் இல்லை.`)}</p>
      )}

      {groups.map(g => (
        <div key={g.key} className="wsp-history-day">
          <h3>{g.label}</h3>
          <ul className="wsp-history-list">
            {g.items.map(({ r, when }) => <Entry key={r.id} r={r} when={when} onDeleted={onDeleted} onChanged={s.update} summaryRef={itemRef(r.id)} />)}
          </ul>
        </div>
      ))}

      {(list.length > FIRST && !searching) || ((all || searching) && more) ? (
        <div className="wsp-history-more">
          {list.length > FIRST && !searching && (
            <button type="button" className="wsp-btn wsp-btn--small" aria-expanded={all} onClick={() => setAll(a => !a)}>
              {all ? t('Show fewer', 'குறைவாகக் காட்டு') : t(`Show all ${list.length}${more ? '+' : ''}`, `எல்லா ${list.length}${more ? '+' : ''} முடிவுகளையும் காட்டு`)}
            </button>
          )}
          {(all || searching) && more && (
            <button type="button" className="wsp-btn wsp-btn--small" onClick={s.older} disabled={s.loadingOlder}>
              {s.loadingOlder ? t('Loading…', 'வருகிறது…') : t('Show older readings', 'பழைய முடிவுகளைக் காட்டு')}
            </button>
          )}
        </div>
      ) : null}
    </section>
  </>)
}
