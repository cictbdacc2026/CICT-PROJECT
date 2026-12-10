import { useCallback, useEffect, useMemo, useState } from 'react'
import { BACKEND_URL } from '../auth'
import { useLang } from '../i18n'
import { AdminPage, Dialog, SearchBox, Segmented, Stats, useToast } from '../components/admin/AdminKit'

// Training data: the cropped letters the recognition model learns from, one
// folder per character. How many examples each has, which need more, and
// every crop of a character, each removable (by its file name, after a
// second tap) when it is wrong or unclear.

const TARGET = 50
const TIERS = [
  { key: 'low', min: 0, max: 10, color: '#a33a26', en: 'Needs more', ta: 'மேலும் தேவை' },
  { key: 'fair', min: 10, max: 30, color: '#b07a1e', en: 'Fair', ta: 'சுமார்' },
  { key: 'good', min: 30, max: 50, color: '#5f8a4a', en: 'Good', ta: 'நன்று' },
  { key: 'excel', min: 50, max: Infinity, color: '#2c5e3a', en: 'Excellent', ta: 'மிகச் சிறப்பு' },
]
const tierOf = n => TIERS.find(t => n >= t.min && n < t.max)
const pctOf = n => Math.min(100, Math.round((n / TARGET) * 100))
const badgeOf = key => (key === 'low' ? 'low' : key === 'fair' ? 'fair' : 'good')
const healthOf = list => (list.length ? Math.round((list.reduce((s, c) => s + Math.min(c.count, TARGET), 0) / list.length / TARGET) * 100) : 0)
const glyphSize = name => (name.length > 6 ? '0.6rem' : name.length > 3 ? '0.8rem' : name.length > 1 ? '1.1rem' : '1.45rem')

const Icon = ({ d }) => <svg className="adm-i" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d={d} /></svg>
const REFRESH = 'M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.2h-3.2'
const DOWNLOAD = 'M10 3.5v9M6 9l4 4 4-4M4 15.5h12'

async function getJSON(url, options) {
  const r = await fetch(url, options)
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(typeof d?.detail === 'string' ? d.detail : `HTTP ${r.status}`)
  return d
}

// every crop of one character
function ClassDialog({ cls, onClose, onChanged }) {
  const { t } = useLang()
  const [images, setImages] = useState(null)
  const [error, setError] = useState(null)
  const [asking, setAsking] = useState(null)
  const [going, setGoing] = useState(null)
  const notify = onChanged
  const tier = tierOf(images ? images.length : cls.count)

  useEffect(() => {
    let alive = true
    getJSON(`${BACKEND_URL}/api/dataset/class-images/${encodeURIComponent(cls.class_name)}`)
      .then(d => { if (alive) setImages(d.images || []) })
      .catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [cls.class_name])

  const remove = async img => {
    setGoing(img.filename); setAsking(null)
    try {
      await getJSON(`${BACKEND_URL}/api/dataset/crop`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ class_name: cls.class_name, filename: img.filename }),
      })
      setImages(list => list.filter(i => i.filename !== img.filename))
      notify(t(`Removed one example from ${cls.class_name}.`, `${cls.class_name} — ஒரு மாதிரி நீக்கப்பட்டது.`))
    } catch (e) {
      notify(t(`Could not remove it: ${e.message}`, `நீக்க முடியவில்லை: ${e.message}`), false)
    } finally { setGoing(null) }
  }

  const n = images ? images.length : cls.count
  return (
    <Dialog title={cls.class_name} status={t('Training examples', 'பயிற்சி மாதிரிகள்')} statusTone="tip" onClose={onClose} className="ds-modal">
      <dl className="ds-modal-strip">
        <div><dt>{t('Examples', 'மாதிரிகள்')}</dt><dd>{n}</dd></div>
        <div><dt>{t('Target', 'இலக்கு')}</dt><dd>{TARGET}+</dd></div>
        <div><dt>{t('Ready', 'தயார்நிலை')}</dt><dd>{pctOf(n)}%</dd></div>
        <div><dt>{t('Quality', 'தரம்')}</dt><dd style={{ color: tier.color }}>{t(tier.en, tier.ta)}</dd></div>
      </dl>
      {error && <p className="adm-form-error" role="alert">{t(`The examples could not be loaded: ${error}`, `மாதிரிகளை ஏற்ற முடியவில்லை: ${error}`)}</p>}
      {!images && !error && (
        <div className="ds-gallery" aria-hidden="true">
          {Array.from({ length: Math.min(cls.count, 18) }).map((_, i) => <div key={i} className="adm-shimmer" style={{ height: '5.5rem' }} />)}
        </div>
      )}
      {images && images.length === 0 && <div className="adm-empty"><strong>{t('No examples left', 'மாதிரிகள் இல்லை')}</strong></div>}
      {images && images.length > 0 && (
        <ul className="ds-gallery" style={{ listStyle: 'none' }}>
          {images.map(img => (
            <li key={img.filename} className={`ds-shot${going === img.filename ? ' is-going' : ''}${asking === img.filename ? ' is-asking' : ''}`}>
              <img src={`data:image/jpeg;base64,${img.b64}`} alt={img.filename} title={img.filename} loading="lazy" />
              {asking === img.filename ? (
                <div className="ds-shot-ask">
                  <span>{t('Remove?', 'நீக்கவா?')}</span>
                  <div>
                    <button type="button" className="yes" onClick={() => remove(img)}>{t('Yes', 'ஆம்')}</button>
                    <button type="button" className="no" onClick={() => setAsking(null)}>{t('No', 'இல்லை')}</button>
                  </div>
                </div>
              ) : (
                <button type="button" className="ds-shot-x" onClick={() => setAsking(img.filename)} disabled={!!going}
                  aria-label={t(`Remove ${img.filename}`, `${img.filename} நீக்கு`)}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="ds-modal-foot">{t('After changing the examples, retrain the model with', 'மாதிரிகளை மாற்றிய பின், மாதிரியை மீண்டும் பயிற்றுவிக்க:')} <code>python scripts/training/retrain_robust.py</code></p>
    </Dialog>
  )
}

export default function DatasetStudio() {
  const { t } = useLang()
  const [classes, setClasses] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('name')
  const [tier, setTier] = useState('all')
  const [view, setView] = useState('grid')
  const [open, setOpen] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [toast, notify] = useToast()

  const load = useCallback(async () => {
    setBusy(true)
    try { const d = await getJSON(`${BACKEND_URL}/api/dataset/stats`); setClasses(d.classes || []); setError(null) }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const list = classes || []
  const total = list.reduce((s, c) => s + c.count, 0)
  const health = healthOf(list)
  const counts = Object.fromEntries(TIERS.map(x => [x.key, list.filter(c => tierOf(c.count).key === x.key).length]))
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const out = list.filter(c => (tier === 'all' || tierOf(c.count).key === tier) && (!q || c.class_name.toLowerCase().includes(q)))
    if (sort === 'most') out.sort((a, b) => b.count - a.count)
    else if (sort === 'fewest') out.sort((a, b) => a.count - b.count)
    else out.sort((a, b) => a.class_name.localeCompare(b.class_name, 'ta'))
    return out
  }, [list, query, tier, sort])

  const exportJSON = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ classes: list.map(({ class_name, count }) => ({ class_name, count })) }, null, 2)], { type: 'application/json' }))
    a.download = `training-data-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    notify(t('The list of characters and counts was downloaded.', 'எழுத்துகளும் எண்ணிக்கைகளும் பதிவிறக்கப்பட்டன.'))
  }

  const healthWord = health >= 75 ? t('Ready to train', 'பயிற்சிக்குத் தயார்') : health >= 50 ? t('Improving', 'மேம்படுகிறது') : t('More examples needed', 'மேலும் மாதிரிகள் தேவை')
  const healthColor = health >= 75 ? '#2c5e3a' : health >= 50 ? '#b07a1e' : '#a33a26'
  const C = 2 * Math.PI * 38

  return (
    <AdminPage
      title={t('Training data', 'பயிற்சித் தரவு')}
      lede={t('The cropped letters the recognition model learns from, one set per character. Aim for at least 50 clear examples of each.',
        'எழுத்து அறியும் மாதிரி கற்கும் வெட்டிய எழுத்துகள், ஒவ்வொரு எழுத்துக்கும் ஒரு தொகுப்பு. ஒவ்வொன்றுக்கும் குறைந்தது 50 தெளிவான மாதிரிகள் இருக்கட்டும்.')}
      actions={(
        <>
          <button type="button" className="wsp-btn" onClick={load} disabled={busy}><Icon d={REFRESH} />{busy ? t('Refreshing…', 'புதுப்பிக்கிறது…') : t('Refresh', 'புதுப்பி')}</button>
          <button type="button" className="wsp-btn" onClick={exportJSON} disabled={!classes}><Icon d={DOWNLOAD} />{t('Download list', 'பட்டியலைப் பதிவிறக்கு')}</button>
        </>
      )}
    >
      <Stats items={[
        { label: t('Characters', 'எழுத்துகள்'), value: classes ? list.length : '–' },
        { label: t('Examples', 'மாதிரிகள்'), value: classes ? total.toLocaleString() : '–', sub: classes && list.length ? t(`about ${Math.round(total / list.length)} each`, `ஒவ்வொன்றுக்கும் சுமார் ${Math.round(total / list.length)}`) : null },
        { label: t('Excellent', 'மிகச் சிறப்பு'), value: classes ? counts.excel : '–', sub: t('50 or more', '50 அல்லது மேல்'), tone: 'good' },
        { label: t('Need more', 'மேலும் தேவை'), value: classes ? counts.low : '–', sub: t('fewer than 10', '10-க்குக் குறைவு'), tone: counts.low ? 'warn' : undefined },
      ]} />

      {error && (
        <div className="adm-error" role="alert" style={{ marginBottom: '1rem' }}>
          <span>{t(`The training data could not be loaded: ${error}`, `பயிற்சித் தரவை ஏற்ற முடியவில்லை: ${error}`)}</span>
          <button type="button" className="wsp-btn wsp-btn--small" onClick={load}>{t('Try again', 'மீண்டும் முயல்')}</button>
        </div>
      )}

      <div className="ds-body">
        <aside className="ds-side">
          <div className="wsp-card ds-health">
            <svg viewBox="0 0 90 90" role="img" aria-label={t(`Overall readiness ${health}%`, `மொத்தத் தயார்நிலை ${health}%`)}>
              <circle className="track" cx="45" cy="45" r="38" />
              {health > 0 && <circle className="bar" cx="45" cy="45" r="38" stroke={healthColor} strokeDasharray={`${(C * health) / 100} ${C}`} transform="rotate(-90 45 45)" />}
              <text x="45" y="52" textAnchor="middle">{classes ? `${health}%` : '–'}</text>
            </svg>
            <strong style={{ color: healthColor }}>{classes ? healthWord : ' '}</strong>
            <span>{t('Overall readiness to train', 'பயிற்சிக்கான மொத்தத் தயார்நிலை')}</span>
          </div>
          <div className="wsp-card">
            <h2 className="adm-section-title">{t('Show', 'காட்டு')}</h2>
            <div className="ds-tiers" role="group" aria-label={t('Quality', 'தரம்')}>
              <button type="button" aria-pressed={tier === 'all'} onClick={() => setTier('all')}><i style={{ background: 'var(--w-accent)' }} /><span>{t('All characters', 'எல்லா எழுத்துகளும்')}</span><b>{list.length}</b></button>
              {TIERS.map(x => (
                <button key={x.key} type="button" aria-pressed={tier === x.key} onClick={() => setTier(x.key)}>
                  <i style={{ background: x.color }} /><span>{t(x.en, x.ta)}</span><b>{counts[x.key]}</b>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <section className="wsp-card" aria-label={t('Characters', 'எழுத்துகள்')}>
          <div className="adm-tools">
            <SearchBox value={query} onChange={setQuery} label={t('Search characters', 'எழுத்துகளைத் தேடு')} placeholder={t('Type a Tamil letter', 'ஒரு தமிழ் எழுத்தை உள்ளிடுங்கள்')} />
            <div className="adm-tools-end">
              <Segmented label={t('Sort', 'வரிசை')} value={sort} onChange={setSort} options={[
                { value: 'name', label: t('A–Z', 'அ–ன') },
                { value: 'fewest', label: t('Fewest', 'குறைவானவை') },
                { value: 'most', label: t('Most', 'அதிகமானவை') },
              ]} />
              <Segmented label={t('View', 'காட்சி')} value={view} onChange={setView} options={[
                { value: 'grid', label: t('Cards', 'அட்டைகள்') },
                { value: 'list', label: t('List', 'பட்டியல்') },
              ]} />
            </div>
          </div>

          {!classes && !error && (
            <div className="ds-grid" aria-hidden="true">
              {Array.from({ length: 9 }).map((_, i) => <div key={i} className="adm-shimmer" style={{ height: '11rem', borderRadius: 12 }} />)}
            </div>
          )}
          {classes && shown.length === 0 && (
            <div className="adm-empty">
              <strong>{query ? t('No character matches', 'எந்த எழுத்தும் பொருந்தவில்லை') : list.length ? t('None in this group', 'இந்தக் குழுவில் எதுவும் இல்லை') : t('No training data yet', 'இன்னும் பயிற்சித் தரவு இல்லை')}</strong>
              <p>{query ? t('Try another letter, or show all characters.', 'வேறு எழுத்தை முயலுங்கள், அல்லது எல்லா எழுத்துகளையும் காட்டுங்கள்.') : t('Send corrected characters to the dataset from the workstation.', 'பணியிடத்திலிருந்து திருத்தப்பட்ட எழுத்துகளைத் தரவுத்தொகுப்புக்கு அனுப்புங்கள்.')}</p>
            </div>
          )}
          {classes && shown.length > 0 && (
            <ul className={view === 'grid' ? 'ds-grid' : 'ds-list'} style={{ listStyle: 'none' }}>
              {shown.map(c => {
                const q = tierOf(c.count)
                return (
                  <li key={c.class_name}>
                    <button type="button" className="ds-card" onClick={() => setOpen(c)} aria-label={t(`${c.class_name}: ${c.count} examples, ${q.en}. Open`, `${c.class_name}: ${c.count} மாதிரிகள், ${q.ta}. திற`)}>
                      <span className="ds-card-top">
                        <span className="ds-glyph" lang="ta" style={{ fontSize: glyphSize(c.class_name) }}>{c.class_name}</span>
                        <span className="ds-card-name">
                          <strong>{c.count.toLocaleString()} <span>{t('examples', 'மாதிரிகள்')}</span></strong>
                          <span className={`adm-badge adm-badge--${badgeOf(q.key)}`}>{t(q.en, q.ta)}</span>
                        </span>
                      </span>
                      <span className="ds-meter-wrap">
                        <span className="ds-meter-row"><span>{t('Ready', 'தயார்நிலை')}</span><span>{pctOf(c.count)}%</span></span>
                        <span className="ds-meter" style={{ display: 'block' }}><i style={{ width: `${pctOf(c.count)}%`, background: q.color }} /></span>
                      </span>
                      <span className="ds-thumbs">
                        {c.previews.length ? c.previews.map((b, i) => <img key={i} src={`data:image/jpeg;base64,${b}`} alt="" />) : <em>{t('No previews', 'முன்னோட்டம் இல்லை')}</em>}
                      </span>
                      <span className="ds-card-foot">
                        <span>{c.count < 10 ? t(`${10 - c.count} more for fair`, `சுமாருக்கு இன்னும் ${10 - c.count}`) : c.count < TARGET ? t(`${TARGET - c.count} more for excellent`, `மிகச் சிறப்புக்கு இன்னும் ${TARGET - c.count}`) : t('Enough examples', 'போதுமான மாதிரிகள்')}</span>
                        <b>{t('View all', 'அனைத்தும்')} →</b>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>

      {open && (
        <ClassDialog cls={open}
          onClose={() => { setOpen(null); if (dirty) { setDirty(false); load() } }}
          onChanged={(msg, ok = true) => { notify(msg, ok); if (ok) setDirty(true) }} />
      )}
      {toast}
    </AdminPage>
  )
}
