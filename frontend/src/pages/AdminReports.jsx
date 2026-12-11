import { useCallback, useEffect, useId, useState } from 'react'
import { listReports, updateReport } from '../auth'
import { useLang } from '../i18n'
import { AdminPage, Segmented, Stats, fmtDate, useToast } from '../components/admin/AdminKit'

// Reports from readers: "this reading is wrong". Each comes with the reading
// as it was shown, so an administrator can see the mistake, correct the
// model's memory or its training data, and mark the report done.

const KIND = {
  letters: ['Letters', 'எழுத்துகள்'],
  translation: ['Meaning', 'பொருள்'],
  other: ['Other', 'பிற'],
}

function Report({ r, onChange }) {
  const { t, lang } = useLang()
  const ids = useId()
  const [note, setNote] = useState(r.admin_note || '')
  const [busy, setBusy] = useState(null)
  const act = async (change, key) => {
    setBusy(key)
    try { await onChange(r, change) } finally { setBusy(null) }
  }
  const noteChanged = (note.trim() || null) !== (r.admin_note || null)
  const open = r.status === 'open'
  return (
    <li className={`rep${open ? '' : ' is-closed'}`}>
      <article aria-labelledby={`${ids}-who`}>
        <header className="rep-head">
          <span className={`adm-badge rep-kind is-${r.kind}`}>{t(...KIND[r.kind])}</span>
          <p id={`${ids}-who`} className="rep-who"><strong>{r.user_name}</strong> <span>{r.user_email}</span></p>
          <time className="rep-when" dateTime={r.created_at}>{fmtDate(r.created_at, lang, true)}</time>
        </header>
        <blockquote className="rep-msg">{r.message}</blockquote>
        {(r.reading || r.modern_tamil || r.english) && (
          <details className="rep-reading">
            <summary>{t('The reading they saw', 'அவர் பார்த்த வாசிப்பு')}{r.filename ? ` · ${r.filename}` : ''}</summary>
            <dl>
              {r.reading && <><dt>{t('As read', 'படித்தது')}</dt><dd lang="ta">{r.reading}</dd></>}
              {r.modern_tamil && <><dt>{t('Modern Tamil', 'இன்றைய தமிழ்')}</dt><dd lang="ta">{r.modern_tamil}</dd></>}
              {r.english && <><dt>{t('English', 'ஆங்கிலம்')}</dt><dd lang="en">{r.english}</dd></>}
            </dl>
          </details>
        )}
        <div className="rep-foot">
          <label className="rep-note">
            <span>{t('Note for the team', 'குழுவுக்கான குறிப்பு')}</span>
            <textarea rows={2} maxLength={2000} value={note} onChange={e => setNote(e.target.value)}
              placeholder={t('What was done, or why not', 'என்ன செய்யப்பட்டது, அல்லது ஏன் இல்லை')} />
          </label>
          <div className="rep-actions">
            {!open && r.resolved_by_name && (
              <span className="rep-closed-by">{r.status === 'resolved' ? t('Resolved by', 'தீர்த்தவர்') : t('Dismissed by', 'நிராகரித்தவர்')} {r.resolved_by_name}</span>
            )}
            {noteChanged && (
              <button type="button" className="wsp-btn wsp-btn--small" disabled={!!busy} onClick={() => act({ admin_note: note }, 'note')}>
                {busy === 'note' ? t('Saving…', 'சேமிக்கிறது…') : t('Save note', 'குறிப்பைச் சேமி')}
              </button>
            )}
            {open ? (
              <>
                <button type="button" className="wsp-btn wsp-btn--small" disabled={!!busy} onClick={() => act({ status: 'dismissed', ...(noteChanged ? { admin_note: note } : {}) }, 'dismiss')}>
                  {t('Dismiss', 'நிராகரி')}
                </button>
                <button type="button" className="wsp-btn wsp-btn--primary wsp-btn--small" disabled={!!busy} onClick={() => act({ status: 'resolved', ...(noteChanged ? { admin_note: note } : {}) }, 'resolve')}>
                  {busy === 'resolve' ? t('Saving…', 'சேமிக்கிறது…') : t('Mark resolved', 'தீர்க்கப்பட்டது')}
                </button>
              </>
            ) : (
              <button type="button" className="wsp-btn wsp-btn--small" disabled={!!busy} onClick={() => act({ status: 'open' }, 'reopen')}>{t('Reopen', 'மீண்டும் திற')}</button>
            )}
          </div>
        </div>
      </article>
    </li>
  )
}

export default function AdminReports() {
  const { t } = useLang()
  const [status, setStatus] = useState('open')
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [toast, notify] = useToast()

  const load = useCallback(async which => {
    setError(null)
    try { setData(await listReports(which)) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { setData(null); load(status) }, [status, load])

  const change = async (r, change) => {
    try {
      const { report } = await updateReport(r.id, change)
      setData(d => {
        if (!d) return d
        const counts = { ...d.counts }
        if (report.status !== r.status) { counts[r.status] -= 1; counts[report.status] += 1 }
        const keep = status === 'all' || report.status === status
        return { counts, reports: keep ? d.reports.map(x => (x.id === r.id ? report : x)) : d.reports.filter(x => x.id !== r.id) }
      })
      notify(change.status === 'resolved' ? t('Marked resolved.', 'தீர்க்கப்பட்டதாகக் குறிக்கப்பட்டது.')
        : change.status === 'dismissed' ? t('Dismissed.', 'நிராகரிக்கப்பட்டது.')
          : change.status === 'open' ? t('Reopened.', 'மீண்டும் திறக்கப்பட்டது.') : t('Note saved.', 'குறிப்பு சேமிக்கப்பட்டது.'))
    } catch (e) {
      notify(e.message, false)
    }
  }

  const c = data?.counts
  const total = c ? c.open + c.resolved + c.dismissed : undefined
  return (
    <AdminPage
      title={t('Reports from readers', 'வாசகர்களின் புகார்கள்')}
      lede={t('Readings that readers say are wrong, with the reading they saw. Correct the memory or the training data, then mark the report resolved.',
        'வாசகர்கள் தவறு எனக் கூறும் வாசிப்புகள், அவர்கள் பார்த்த வாசிப்புடன். நினைவகத்தையோ பயிற்சித் தரவையோ திருத்திய பின், புகாரைத் தீர்க்கப்பட்டதாகக் குறியுங்கள்.')}
    >
      <Stats items={[
        { label: t('Open', 'திறந்தவை'), value: c ? c.open : '–', tone: c?.open ? 'warn' : undefined },
        { label: t('Resolved', 'தீர்க்கப்பட்டவை'), value: c ? c.resolved : '–', tone: c?.resolved ? 'good' : undefined },
        { label: t('Dismissed', 'நிராகரிக்கப்பட்டவை'), value: c ? c.dismissed : '–' },
      ]} />
      <section className="wsp-card adm-stack" aria-label={t('Reports', 'புகார்கள்')}>
        <div className="adm-tools">
          <Segmented label={t('Show', 'காட்டு')} value={status} onChange={setStatus} options={[
            { value: 'open', label: t('Open', 'திறந்தவை'), count: c?.open },
            { value: 'resolved', label: t('Resolved', 'தீர்க்கப்பட்டவை'), count: c?.resolved },
            { value: 'dismissed', label: t('Dismissed', 'நிராகரிக்கப்பட்டவை'), count: c?.dismissed },
            { value: 'all', label: t('All', 'அனைத்தும்'), count: total },
          ]} />
        </div>
        {error && (
          <div className="adm-error" role="alert">
            <span>{error}</span>
            <button type="button" className="wsp-btn wsp-btn--small" onClick={() => load(status)}>{t('Try again', 'மீண்டும் முயல்க')}</button>
          </div>
        )}
        {!data && !error && <div className="adm-loading"><span className="wsp-spin" aria-hidden="true" />{t('Loading reports…', 'புகார்கள் ஏற்றப்படுகின்றன…')}</div>}
        {data && data.reports.length === 0 && (
          <div className="adm-empty">
            <strong>{status === 'open' ? t('Nothing waiting', 'காத்திருப்பது எதுவும் இல்லை') : t('No reports here', 'இங்கே புகார்கள் இல்லை')}</strong>
            <p>{status === 'open'
              ? t('When a reader reports a wrong reading, it appears here.', 'வாசகர் ஒருவர் தவறான வாசிப்பைத் தெரிவித்தால், அது இங்கே தோன்றும்.')
              : t('Choose another filter above.', 'மேலே வேறு வடிகட்டியைத் தேர்வு செய்யுங்கள்.')}</p>
          </div>
        )}
        {data && data.reports.length > 0 && (
          <ul className="rep-list">{data.reports.map(r => <Report key={r.id} r={r} onChange={change} />)}</ul>
        )}
      </section>
      {toast}
    </AdminPage>
  )
}
