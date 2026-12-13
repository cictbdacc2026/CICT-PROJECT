import { useCallback } from 'react'
import { useLang } from '../i18n'
import { Bilingual, CopyButton } from '../reading/ReadingParts'
import { groupByDay, readingTexts } from '../reading/history'
import DeleteReading, { useDeleteReading, useListDeletes } from '../reading/DeleteReading'
import ReadingActions from '../reading/ReadingActions'
import ReadingDetails, { ForgetPhoto, SavedPhoto } from '../reading/ReadingDetails'
import { SearchBox } from '../reading/SavedReadings'
import { fromSaved } from '../reading/sheet'
import { useReadingSearch } from '../reading/useReadingSearch'
import { Icon } from './ui'

// Every reading the visitor has made, newest first, grouped by day; older ones
// a page at a time, and a search by title, place, notes or text. Each opens in
// place to its full text, with its title, place and notes to add, to copy,
// share, print or delete.

const LOOK = {
  row: 'm-del',
  ask: 'm-btn m-btn--small m-btn--danger',
  icon: 'm-icon',
  question: 'm-del-ask',
  actions: 'm-del-actions',
  keep: 'm-btn m-btn--grow',
  confirm: 'm-btn m-btn--grow m-btn--danger-solid',
}

function Entry({ r, when, onDeleted, onChanged, summaryRef }) {
  const { t } = useLang()
  const { tamil, modern, meaning } = readingTexts(r)
  const del = useDeleteReading(r.id, onDeleted)
  const details = { title: r.title || '', place: r.place || '', notes: r.notes || '' }
  return (
    <li className={del.phase === 'gone' ? 'is-leaving' : undefined}>
      <details className="m-entry">
        <summary ref={summaryRef}>
          <span className="m-entry-top">
            <span className="m-entry-time">{when}</span>
            {r.filename && <span className="m-entry-file">{r.filename}</span>}
            <Icon name="chevron" className="m-icon m-entry-chev" />
          </span>
          <span className="m-entry-row">
            {r.has_photo && <SavedPhoto id={r.id} className="m-entry-thumb" />}
            <span className="m-entry-texts">
              {r.title && <span className="m-entry-title">{r.title}</span>}
              <span className="m-entry-ta" lang="ta">{tamil || t('(no letters read)', '(எழுத்துகள் இல்லை)')}</span>
              {r.place
                ? <span className="m-entry-place">{r.place}</span>
                : r.english && <span className="m-entry-en" lang="en">{r.english}</span>}
            </span>
          </span>
        </summary>
        <div className="m-entry-body">
          <ReadingDetails id={r.id} value={details} onSaved={row => onChanged(r.id, row)} look="m" />
          {r.has_photo && (
            <figure className="m-entry-photo">
              <SavedPhoto id={r.id} className="m-entry-photo-img" alt={t('The photo kept with this reading', 'இந்த முடிவுடன் வைக்கப்பட்ட படம்')} />
              <figcaption><ForgetPhoto id={r.id} look="m" onGone={() => onChanged(r.id, { has_photo: false })} /></figcaption>
            </figure>
          )}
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
          {(meaning || r.english) && (
            <section>
              <h3 className="m-entry-meaning-title">{t('Meaning', 'பொருள்')}</h3>
              <Bilingual ta={meaning} en={r.english} look="m" />
            </section>
          )}
          <ReadingActions sheet={fromSaved(r)} look="m" />
          <div className="m-entry-foot">
            <DeleteReading del={del} look={LOOK} />
          </div>
        </div>
      </details>
    </li>
  )
}

export default function ReadingsTab({ visible, onRead }) {
  const { t, lang } = useLang()
  // fresh each time the tab is opened (a reading may have finished meanwhile)
  const s = useReadingSearch(visible)
  const { status, list, more, q, query } = s
  const searching = !!query
  const groups = groupByDay(list, t, lang)
  const { heading, leaving, note, itemRef } = useListDeletes(list, t('Reading deleted.', 'முடிவு நீக்கப்பட்டது.'))
  const { remove } = s
  const onDeleted = useCallback(id => { leaving(id); remove(id) }, [leaving, remove])
  const count = searching
    ? (list.length ? t(`${list.length}${more ? '+' : ''} found`, `${list.length}${more ? '+' : ''} கிடைத்தன`) : t('None found', 'எதுவும் கிடைக்கவில்லை'))
    : ''

  return (
    <div className="m-pane">
      <main id="m-main" className="m-pane-main">
        <p className="m-hidden" aria-live="polite">{note}</p>
        <h1 className="m-title" ref={heading} tabIndex={-1}>{t('Your readings', 'உங்கள் முடிவுகள்')}</h1>
        <p className="m-lede">{list.length && !searching
          ? t(`${list.length}${more ? '+' : ''} ${list.length === 1 ? 'reading' : 'readings'}, kept in your account.`, `உங்கள் கணக்கில் ${list.length}${more ? '+' : ''} முடிவுகள் சேமிக்கப்பட்டுள்ளன.`)
          : t('Every reading you make is kept here, in your account.', 'நீங்கள் படிக்கும் ஒவ்வொரு கல்வெட்டும் இங்கே, உங்கள் கணக்கில் சேமிக்கப்படும்.')}</p>

        {(list.length > 3 || more || searching) && (
          <SearchBox value={q} onChange={s.setQ} count={count} searching={status === 'loading'} look="m" />
        )}

        {(status === 'loading' || status === 'idle') && !list.length && !searching && (
          <ul className="m-skeleton" aria-label={t('Loading your readings', 'உங்கள் முடிவுகள் வருகின்றன')}>
            {[0, 1, 2].map(i => <li key={i}><span /><span /><span /></li>)}
          </ul>
        )}

        {status === 'error' && (
          <div className="m-empty" role="alert">
            <Icon name="alert" className="m-icon m-empty-icon" />
            <p><strong>{t('Your readings could not be loaded', 'உங்கள் முடிவுகளைக் கொண்டுவர முடியவில்லை')}</strong></p>
            <p className="m-small">{t('Check your connection, then try again.', 'இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயலுங்கள்.')}</p>
            <button type="button" className="m-btn" onClick={s.reload}>{t('Try again', 'மீண்டும் முயல்க')}</button>
          </div>
        )}

        {status === 'done' && list.length === 0 && !searching && (
          <div className="m-empty">
            <Icon name="read" className="m-icon m-empty-icon" />
            <p><strong>{t('No readings yet', 'இன்னும் எதுவும் படிக்கவில்லை')}</strong></p>
            <p className="m-small">{t('Photograph an inscription and its reading will appear here.', 'ஒரு கல்வெட்டைப் படம் எடுங்கள்; அதன் முடிவு இங்கே தோன்றும்.')}</p>
            <button type="button" className="m-btn m-btn--primary" onClick={onRead}>{t('Read an inscription', 'கல்வெட்டைப் படியுங்கள்')}</button>
          </div>
        )}

        {status === 'done' && list.length === 0 && searching && (
          <p className="m-small m-search-none">{t(`No reading has “${query}” in its title, place, notes or text.`, `“${query}” என்பது எந்த முடிவின் தலைப்பு, இடம், குறிப்பு அல்லது உரையிலும் இல்லை.`)}</p>
        )}

        {groups.map(g => (
          <section key={g.key} className="m-day" aria-label={g.label}>
            <h2 className="m-day-title">{g.label}</h2>
            <ul className="m-entries">
              {g.items.map(({ r, when }) => <Entry key={r.id} r={r} when={when} onDeleted={onDeleted} onChanged={s.update} summaryRef={itemRef(r.id)} />)}
            </ul>
          </section>
        ))}

        {more && (
          <button type="button" className="m-btn m-btn--block m-older" onClick={s.older} disabled={s.loadingOlder}>
            {s.loadingOlder ? t('Loading…', 'வருகிறது…') : t('Show older readings', 'பழைய முடிவுகளைக் காட்டு')}
          </button>
        )}
      </main>
    </div>
  )
}
