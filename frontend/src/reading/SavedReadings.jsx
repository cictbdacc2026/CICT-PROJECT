import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../i18n'
import { listReadings } from '../auth'
import { CopyButton } from './ReadingParts'
import { groupByDay, readingTexts } from './history'

// The visitor's saved readings, under the upload area of the workspace: the
// latest few, grouped by day, each opening in place to its full text. Loaded
// each time the workspace is open (`active`); nothing is shown until there is
// at least one reading.

const FIRST = 4

function Entry({ r, when }) {
  const { t } = useLang()
  const { tamil, modern, english } = readingTexts(r)
  return (
    <li>
      <details className="wsp-entry">
        <summary>
          <span className="wsp-entry-time">{when}</span>
          <span className="wsp-entry-text">
            <span className="wsp-entry-ta" lang="ta">{tamil || t('(no letters read)', '(எழுத்துகள் இல்லை)')}</span>
            {english && <span className="wsp-entry-en" lang="en">{english}</span>}
          </span>
          <span className="wsp-entry-side">
            {r.filename && <span className="wsp-entry-file" title={r.filename}>{r.filename}</span>}
            <svg className="wsp-entry-chev" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" /></svg>
          </span>
        </summary>
        <div className="wsp-entry-body">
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
          {english && (
            <section>
              <div className="wsp-pane-head"><h4>{t('In English', 'ஆங்கிலத்தில்')}</h4><CopyButton text={english} label={t('Copy', 'நகலெடு')} /></div>
              <p className="wsp-en" lang="en">{english}</p>
            </section>
          )}
        </div>
      </details>
    </li>
  )
}

export default function SavedReadings({ active }) {
  const { t, lang } = useLang()
  const [state, setState] = useState({ status: 'idle', list: [] })
  const [all, setAll] = useState(false)
  const load = useCallback(() => {
    let alive = true
    setState(s => ({ ...s, status: s.list.length ? 'done' : 'loading' }))
    listReadings()
      .then(list => { if (alive) setState({ status: 'done', list }) })
      .catch(() => { if (alive) setState(s => ({ ...s, status: s.list.length ? 'done' : 'error' })) })
    return () => { alive = false }
  }, [])
  useEffect(() => (active ? load() : undefined), [active, load])

  const { status, list } = state
  if (status === 'idle' || (status === 'done' && !list.length)) return null
  const groups = groupByDay(all ? list : list.slice(0, FIRST), t, lang)
  const count = list.length >= 50
    ? t('Your last 50', 'கடைசி 50')
    : t(`${list.length} kept in your account`, `உங்கள் கணக்கில் ${list.length}`)

  return (
    <section className="wsp-history" aria-labelledby="wsp-history-title">
      <header className="wsp-history-head">
        <h2 id="wsp-history-title">{t('Your readings', 'உங்கள் முடிவுகள்')}</h2>
        {list.length > 0 && <p>{count}</p>}
      </header>

      {status === 'loading' && (
        <ul className="wsp-history-skel" aria-label={t('Loading your readings', 'உங்கள் முடிவுகள் வருகின்றன')}>
          {[0, 1, 2].map(i => <li key={i} />)}
        </ul>
      )}

      {status === 'error' && (
        <p className="wsp-history-error" role="alert">
          {t('Your readings could not be loaded.', 'உங்கள் முடிவுகளைக் கொண்டுவர முடியவில்லை.')}{' '}
          <button type="button" className="wsp-link" onClick={load}>{t('Try again', 'மீண்டும் முயல்க')}</button>
        </p>
      )}

      {groups.map(g => (
        <div key={g.key} className="wsp-history-day">
          <h3>{g.label}</h3>
          <ul className="wsp-history-list">
            {g.items.map(({ r, when }) => <Entry key={r.id} r={r} when={when} />)}
          </ul>
        </div>
      ))}

      {list.length > FIRST && (
        <div className="wsp-history-more">
          <button type="button" className="wsp-btn wsp-btn--small" aria-expanded={all} onClick={() => setAll(a => !a)}>
            {all ? t('Show fewer', 'குறைவாகக் காட்டு') : t(`Show all ${list.length}`, `எல்லா ${list.length} முடிவுகளையும் காட்டு`)}
          </button>
        </div>
      )}
    </section>
  )
}
