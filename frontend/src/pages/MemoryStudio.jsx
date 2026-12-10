import { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { BACKEND_URL } from '../auth'
import { useLang } from '../i18n'
import { AdminPage, ConfirmDialog, SearchBox, Segmented, Stats, useToast } from '../components/admin/AdminKit'

// Correction memory: what the workstation has learnt from administrators'
// corrections. Characters it now recognises from a corrected example (kept
// as feature vectors), and the boxes saved for each photo's layout. Each can
// be removed on its own; clearing a whole store asks first.

const Icon = ({ d }) => <svg className="adm-i" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d={d} /></svg>
const REFRESH = 'M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.2h-3.2'
const DOWNLOAD = 'M10 3.5v9M6 9l4 4 4-4M4 15.5h12'
const TRASH = 'M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6'

export default function MemoryStudio() {
  const { t } = useLang()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('chars')
  const [query, setQuery] = useState('')
  const [ask, setAsk] = useState(null)
  const [toast, notify] = useToast()

  const load = async () => {
    setBusy(true)
    try {
      const { data: d } = await axios.get(`${BACKEND_URL}/api/memory-summary`)
      setData(d); setError(null)
    } catch (e) {
      setError(e?.response?.data?.detail || t('The memory could not be loaded. Check that the backend is running.', 'நினைவகத்தை ஏற்ற முடியவில்லை. பேக்எண்ட் இயங்குகிறதா எனப் பாருங்கள்.'))
    } finally { setBusy(false) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const chars = data?.vector_memories || []
  const layouts = useMemo(() => Object.entries(data?.layout_memories || {}), [data])
  const boxCount = layouts.reduce((n, [, boxes]) => n + boxes.length, 0)
  const q = query.trim()
  const shownChars = chars.filter(c => !q || (c.modern_tamil || '').includes(q))
  const shownLayouts = layouts.filter(([f]) => !q || f.toLowerCase().includes(q.toLowerCase()))
  const distinct = new Set(chars.map(c => c.modern_tamil)).size

  // one action against the server, then the fresh summary
  const act = async (call, msg) => {
    await call()
    notify(msg)
    await load()
  }

  const exportJSON = () => {
    if (!data) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    a.download = `correction-memory-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    notify(t('A copy of the memory was downloaded.', 'நினைவகத்தின் நகல் பதிவிறக்கப்பட்டது.'))
  }

  const dialogs = {
    char: c => (
      <ConfirmDialog danger title={t('Forget this character?', 'இந்த எழுத்தை மறக்கவா?')} status={t(`Example ${c.index + 1}`, `மாதிரி ${c.index + 1}`)}
        confirmLabel={t('Forget it', 'மற')} onClose={() => setAsk(null)}
        onConfirm={() => act(() => axios.delete(`${BACKEND_URL}/api/delete-vector-memory/${c.index}`), t(`Forgot one example of ${c.modern_tamil}.`, `${c.modern_tamil} — ஒரு மாதிரி மறக்கப்பட்டது.`))}>
        <p>{t('The workstation stops using this corrected example of', 'திருத்தப்பட்ட இந்த மாதிரியைப் பணியிடம் இனிப் பயன்படுத்தாது:')} <strong className="tamil">{c.modern_tamil}</strong>{t('. Other examples of the same letter stay.', '. அதே எழுத்தின் மற்ற மாதிரிகள் அப்படியே இருக்கும்.')}</p>
      </ConfirmDialog>
    ),
    layout: f => (
      <ConfirmDialog danger title={t('Clear this photo’s saved boxes?', 'இந்தப் படத்தின் சேமித்த கட்டங்களை அழிக்கவா?')} status={f}
        confirmLabel={t('Clear boxes', 'கட்டங்களை அழி')} onClose={() => setAsk(null)}
        onConfirm={() => act(() => axios.post(`${BACKEND_URL}/api/delete-layout-memory`, { filename: f }), t('The saved boxes were cleared.', 'சேமித்த கட்டங்கள் அழிக்கப்பட்டன.'))}>
        <p>{t('The next time this photo is read, its characters are found afresh instead of from the boxes you adjusted.', 'அடுத்த முறை இந்தப் படம் படிக்கப்படும்போது, நீங்கள் சரிசெய்த கட்டங்களுக்குப் பதிலாக எழுத்துகள் புதிதாகக் கண்டறியப்படும்.')}</p>
      </ConfirmDialog>
    ),
    allChars: () => (
      <ConfirmDialog danger title={t('Forget every learnt character?', 'கற்ற எல்லா எழுத்துகளையும் மறக்கவா?')} status={t(`${chars.length} examples`, `${chars.length} மாதிரிகள்`)}
        confirmLabel={t('Forget all characters', 'எல்லாவற்றையும் மற')} onClose={() => setAsk(null)}
        onConfirm={() => act(() => axios.post(`${BACKEND_URL}/api/clear-vector-memory`), t('Every learnt character was forgotten.', 'கற்ற எல்லா எழுத்துகளும் மறக்கப்பட்டன.'))}>
        <p>{t('Recognition goes back to the trained model alone. This cannot be undone; download a copy first if you may want it again.', 'எழுத்து அறிதல் பயிற்சி பெற்ற மாதிரியை மட்டுமே சார்ந்திருக்கும். இதைத் திரும்பப் பெற முடியாது; தேவைப்படலாம் என்றால் முதலில் நகலைப் பதிவிறக்குங்கள்.')}</p>
      </ConfirmDialog>
    ),
    allLayouts: () => (
      <ConfirmDialog danger title={t('Clear every photo’s saved boxes?', 'எல்லாப் படங்களின் சேமித்த கட்டங்களையும் அழிக்கவா?')} status={t(`${layouts.length} photos`, `${layouts.length} படங்கள்`)}
        confirmLabel={t('Clear all boxes', 'எல்லாக் கட்டங்களையும் அழி')} onClose={() => setAsk(null)}
        onConfirm={() => act(() => axios.post(`${BACKEND_URL}/api/clear-segmentation-memory`), t('Every saved box was cleared.', 'சேமித்த எல்லாக் கட்டங்களும் அழிக்கப்பட்டன.'))}>
        <p>{t('Every photo is segmented afresh the next time it is read. This cannot be undone.', 'அடுத்த முறை படிக்கும்போது ஒவ்வொரு படமும் புதிதாகப் பிரிக்கப்படும். இதைத் திரும்பப் பெற முடியாது.')}</p>
      </ConfirmDialog>
    ),
    everything: () => (
      <ConfirmDialog danger title={t('Clear all correction memory?', 'எல்லாத் திருத்த நினைவகத்தையும் அழிக்கவா?')} status={t('Characters and boxes', 'எழுத்துகளும் கட்டங்களும்')}
        confirmLabel={t('Clear everything', 'அனைத்தையும் அழி')} onClose={() => setAsk(null)}
        onConfirm={() => act(() => axios.post(`${BACKEND_URL}/api/clear-all-memory`), t('All correction memory was cleared.', 'எல்லாத் திருத்த நினைவகமும் அழிக்கப்பட்டது.'))}>
        <p>{t(`Forgets ${chars.length} learnt character examples and the saved boxes of ${layouts.length} photos. This cannot be undone.`,
          `கற்ற ${chars.length} எழுத்து மாதிரிகளும் ${layouts.length} படங்களின் சேமித்த கட்டங்களும் மறக்கப்படும். இதைத் திரும்பப் பெற முடியாது.`)}</p>
      </ConfirmDialog>
    ),
  }

  return (
    <AdminPage
      title={t('Correction memory', 'சேமித்த திருத்தங்கள்')}
      lede={t('What the workstation has learnt from your corrections: characters it now knows from a corrected example, and the boxes saved for each photo.',
        'உங்கள் திருத்தங்களிலிருந்து பணியிடம் கற்றவை: திருத்தப்பட்ட மாதிரியிலிருந்து அறியும் எழுத்துகள், ஒவ்வொரு படத்துக்கும் சேமித்த கட்டங்கள்.')}
      actions={(
        <>
          <button type="button" className="wsp-btn" onClick={load} disabled={busy}><Icon d={REFRESH} />{t('Refresh', 'புதுப்பி')}</button>
          <button type="button" className="wsp-btn" onClick={exportJSON} disabled={!data}><Icon d={DOWNLOAD} />{t('Download a copy', 'நகலைப் பதிவிறக்கு')}</button>
        </>
      )}
    >
      <Stats items={[
        { label: t('Learnt examples', 'கற்ற மாதிரிகள்'), value: data ? chars.length : '–', sub: data ? t(`${distinct} different letters`, `${distinct} வெவ்வேறு எழுத்துகள்`) : null },
        { label: t('Photos with saved boxes', 'கட்டங்கள் சேமித்த படங்கள்'), value: data ? layouts.length : '–' },
        { label: t('Saved boxes', 'சேமித்த கட்டங்கள்'), value: data ? boxCount : '–', sub: t('added or adjusted by hand', 'கையால் சேர்த்தவை அல்லது சரிசெய்தவை') },
      ]} />

      {error && (
        <div className="adm-error" role="alert" style={{ marginBottom: '1rem' }}>
          <span>{error}</span>
          <button type="button" className="wsp-btn wsp-btn--small" onClick={load}>{t('Try again', 'மீண்டும் முயல்')}</button>
        </div>
      )}

      <section className="wsp-card">
        <div className="adm-tools">
          <Segmented label={t('Show', 'காட்டு')} value={tab} onChange={v => { setTab(v); setQuery('') }} options={[
            { value: 'chars', label: t('Learnt characters', 'கற்ற எழுத்துகள்'), count: chars.length },
            { value: 'layouts', label: t('Saved boxes', 'சேமித்த கட்டங்கள்'), count: layouts.length },
          ]} />
          <div className="adm-tools-end" style={{ flex: '1 1 16rem', justifyContent: 'flex-end' }}>
            <SearchBox value={query} onChange={setQuery}
              label={tab === 'chars' ? t('Search characters', 'எழுத்துகளைத் தேடு') : t('Search photos', 'படங்களைத் தேடு')}
              placeholder={tab === 'chars' ? t('Type a Tamil letter', 'ஒரு தமிழ் எழுத்தை உள்ளிடுங்கள்') : t('Search by file name', 'கோப்புப் பெயரால் தேடுங்கள்')} />
          </div>
        </div>

        {!data && !error && <div className="adm-loading"><span className="wsp-spin" aria-hidden="true" />{t('Loading the memory…', 'நினைவகம் ஏற்றப்படுகிறது…')}</div>}

        {data && tab === 'chars' && (shownChars.length === 0 ? (
          <div className="adm-empty">
            <strong>{q ? t('No learnt example of that letter', 'அந்த எழுத்துக்குக் கற்ற மாதிரி இல்லை') : t('Nothing learnt yet', 'இன்னும் எதுவும் கற்கவில்லை')}</strong>
            <p>{q ? t('Try another letter.', 'வேறு எழுத்தை முயலுங்கள்.') : t('Correct a character on the workstation and it is remembered here.', 'பணியிடத்தில் ஓர் எழுத்தைத் திருத்தினால் அது இங்கே நினைவில் வைக்கப்படும்.')}</p>
          </div>
        ) : (
          <ul className="mem-chars" style={{ listStyle: 'none' }}>
            {shownChars.map(c => (
              <li key={c.index} className="mem-char">
                <span className="mem-char-n"><span>#{c.index + 1}</span></span>
                <span className="mem-char-glyph" lang="ta">{c.modern_tamil}</span>
                <button type="button" className="wsp-btn wsp-btn--small wsp-btn--danger" onClick={() => setAsk(() => () => dialogs.char(c))}>{t('Forget', 'மற')}</button>
              </li>
            ))}
          </ul>
        ))}

        {data && tab === 'layouts' && (shownLayouts.length === 0 ? (
          <div className="adm-empty">
            <strong>{q ? t('No photo by that name', 'அந்தப் பெயரில் படம் இல்லை') : t('No saved boxes yet', 'இன்னும் சேமித்த கட்டங்கள் இல்லை')}</strong>
            <p>{q ? t('Check the file name.', 'கோப்புப் பெயரைச் சரிபாருங்கள்.') : t('Add, resize or split a box on the workstation and the photo’s boxes are kept here.', 'பணியிடத்தில் ஒரு கட்டத்தைச் சேர்த்தால், அளவு மாற்றினால் அல்லது பிரித்தால், அந்தப் படத்தின் கட்டங்கள் இங்கே வைக்கப்படும்.')}</p>
          </div>
        ) : (
          <div className="mem-layouts">
            {shownLayouts.map(([file, boxes]) => (
              <article key={file} className="mem-layout">
                <div className="mem-layout-head">
                  <div>
                    <strong>{file}</strong>
                    <span>{t(`${boxes.length} saved box${boxes.length === 1 ? '' : 'es'}`, `${boxes.length} சேமித்த கட்டங்கள்`)}</span>
                  </div>
                  <button type="button" className="wsp-btn wsp-btn--small wsp-btn--danger" onClick={() => setAsk(() => () => dialogs.layout(file))}><Icon d={TRASH} />{t('Clear boxes', 'கட்டங்களை அழி')}</button>
                </div>
                <div className="mem-boxes">
                  {boxes.map((b, i) => (
                    <span key={i} className="mem-box" title={`x ${b.x}, y ${b.y}, ${b.w} × ${b.h}`}>
                      <b lang="ta">{b.modern_tamil || '?'}</b>
                      {b.w} × {b.h}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        ))}
      </section>

      {data && (chars.length > 0 || layouts.length > 0) && (
        <section className="wsp-card mem-danger" aria-labelledby="mem-danger-title">
          <h2 id="mem-danger-title" className="adm-section-title">{t('Start over', 'புதிதாகத் தொடங்கு')}</h2>
          {chars.length > 0 && (
            <div className="mem-danger-row">
              <div><strong>{t('Forget every learnt character', 'கற்ற எல்லா எழுத்துகளையும் மற')}</strong><span>{t('Recognition goes back to the trained model alone.', 'எழுத்து அறிதல் பயிற்சி பெற்ற மாதிரியை மட்டுமே சார்ந்திருக்கும்.')}</span></div>
              <button type="button" className="wsp-btn wsp-btn--danger" onClick={() => setAsk(() => dialogs.allChars)}>{t('Forget characters', 'எழுத்துகளை மற')}</button>
            </div>
          )}
          {layouts.length > 0 && (
            <div className="mem-danger-row">
              <div><strong>{t('Clear every photo’s saved boxes', 'எல்லாப் படங்களின் கட்டங்களையும் அழி')}</strong><span>{t('Each photo is segmented afresh when next read.', 'அடுத்த முறை ஒவ்வொரு படமும் புதிதாகப் பிரிக்கப்படும்.')}</span></div>
              <button type="button" className="wsp-btn wsp-btn--danger" onClick={() => setAsk(() => dialogs.allLayouts)}>{t('Clear boxes', 'கட்டங்களை அழி')}</button>
            </div>
          )}
          {chars.length > 0 && layouts.length > 0 && (
            <div className="mem-danger-row">
              <div><strong>{t('Clear all correction memory', 'எல்லாத் திருத்த நினைவகத்தையும் அழி')}</strong><span>{t('Both of the above, at once.', 'மேலே உள்ள இரண்டும், ஒரே நேரத்தில்.')}</span></div>
              <button type="button" className="wsp-btn wsp-btn--danger is-solid" onClick={() => setAsk(() => dialogs.everything)}>{t('Clear everything', 'அனைத்தையும் அழி')}</button>
            </div>
          )}
        </section>
      )}

      {ask && ask()}
      {toast}
    </AdminPage>
  )
}
