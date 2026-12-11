import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { clearBrowserErrors, listActivity, listBrowserErrors, systemStatus } from '../auth'
import { useLang } from '../i18n'
import { AdminPage, ConfirmDialog, Stats, fmtDate, useToast } from '../components/admin/AdminKit'

// The server at a glance, for the administrators: whether the reading models
// are ready, the services that are on, the last backup, how much the site is
// used, the errors visitors' browsers ran into, and the account activity.
// Everything comes from the site's own server (backend/activity.py).

const BAR = '#a8541c' // checked against the card's stone: colour, contrast and chroma

const num = (n, lang) => (n == null ? '–' : new Intl.NumberFormat(lang === 'ta' ? 'ta-IN' : 'en-IN').format(n))

function bytes(n, t) {
  if (n == null) return '–'
  const gb = n / 1e9
  if (gb >= 1) return t(`${gb.toFixed(gb >= 100 ? 0 : 1)} GB`, `${gb.toFixed(gb >= 100 ? 0 : 1)} GB`)
  return t(`${Math.max(1, Math.round(n / 1e6))} MB`, `${Math.max(1, Math.round(n / 1e6))} MB`)
}

function span(seconds, t) {
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60), d = Math.floor(h / 24)
  if (d >= 1) return t(`${d} day${d === 1 ? '' : 's'}`, `${d} நாள்`)
  if (h >= 1) return t(`${h} hour${h === 1 ? '' : 's'}`, `${h} மணி நேரம்`)
  return t(`${Math.max(1, m)} minute${m === 1 ? '' : 's'}`, `${Math.max(1, m)} நிமிடம்`)
}

const ago = (iso, t) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  return s < 90 ? t('just now', 'இப்போது') : t(`${span(s, t)} ago`, `${span(s, t)} முன்`)
}

// ── Readings per day ─────────────────────────────────────────────────────

function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)))
    ro.observe(el)
    setWidth(Math.round(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

const niceMax = v => {
  if (v <= 4) return 4
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map(f => f * p).find(m => m >= v)
}

const dayLabel = (day, lang, long = false) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-IN',
    long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' })

function DailyChart({ days }) {
  const { t, lang } = useLang()
  const ids = useId()
  const [box, width] = useWidth()
  const [hover, setHover] = useState(null)
  const H = 168, top = 10, bottom = 24, left = 30
  const plotW = Math.max(0, width - left)
  const max = niceMax(Math.max(...days.map(d => d.read), 0))
  const step = plotW / days.length
  const barW = Math.max(2, step - 2) // a 2px gap of the card between bars
  const y = v => top + (H - top - bottom) * (1 - v / max)
  const base = y(0)
  const total = days.reduce((a, d) => a + d.read, 0)

  const pick = e => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.floor((e.clientX - r.left - left) / step)
    setHover(i >= 0 && i < days.length ? i : null)
  }
  const bar = (d, i) => {
    if (!d.read) return null
    const x = left + i * step + 1, h = base - y(d.read), r = Math.min(4, barW / 2, h)
    // rounded at the top, square on the baseline
    return (
      <path key={d.day} fill={BAR} opacity={hover == null || hover === i ? 1 : 0.55}
        d={`M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + barW - r}Q${x + barW},${base - h} ${x + barW},${base - h + r}V${base}Z`} />
    )
  }
  const h = hover != null ? days[hover] : null
  const tipLeft = hover != null ? Math.min(Math.max(left + hover * step + step / 2, 70), Math.max(70, width - 70)) : 0

  return (
    <figure className="sys-chart" aria-labelledby={`${ids}-title`}>
      <figcaption id={`${ids}-title`} className="sys-chart-title">
        {t('Inscriptions read per day, last 30 days', 'நாள்தோறும் படிக்கப்பட்ட கல்வெட்டுகள், கடந்த 30 நாள்கள்')}
        <span>{t(`${num(total, lang)} in all · administrators' readings not counted`, `மொத்தம் ${num(total, lang)} · நிர்வாகிகளின் வாசிப்புகள் சேர்க்கப்படவில்லை`)}</span>
      </figcaption>
      <div ref={box} className="sys-chart-plot">
        {width > 0 && (
          <svg width={width} height={H} role="img" onPointerMove={pick} onPointerLeave={() => setHover(null)}
            aria-label={t(`Bar chart: ${num(total, lang)} inscriptions read in 30 days. The table below has each day.`,
              `பட்டை வரைபடம்: 30 நாள்களில் ${num(total, lang)} கல்வெட்டுகள் படிக்கப்பட்டன. ஒவ்வொரு நாளும் கீழுள்ள அட்டவணையில் உள்ளது.`)}>
            {[0, max / 2, max].map(v => (
              <g key={v}>
                <line x1={left} x2={width} y1={y(v)} y2={y(v)} className={v === 0 ? 'sys-axis' : 'sys-grid'} />
                <text x={left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="sys-tick">{num(v, lang)}</text>
              </g>
            ))}
            {days.map(bar)}
            {[0, Math.floor(days.length / 2), days.length - 1].map((i, k) => (
              <text key={i} x={left + i * step + step / 2} y={H - 6} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'} className="sys-tick">
                {dayLabel(days[i].day, lang)}
              </text>
            ))}
            {hover != null && <line x1={left + hover * step + step / 2} x2={left + hover * step + step / 2} y1={top} y2={base} className="sys-cross" />}
          </svg>
        )}
        {h && (
          <div className="sys-tip" style={{ left: tipLeft }} role="status">
            <strong>{dayLabel(h.day, lang, true)}</strong>
            <span>{t(`${num(h.read, lang)} read`, `${num(h.read, lang)} வாசிப்பு`)}</span>
            <span>{t(`${num(h.ai, lang)} translated`, `${num(h.ai, lang)} மொழிபெயர்ப்பு`)}</span>
          </div>
        )}
        {total === 0 && <p className="sys-chart-empty">{t('No readings in the last 30 days yet.', 'கடந்த 30 நாள்களில் இன்னும் வாசிப்புகள் இல்லை.')}</p>}
      </div>
      <details className="sys-table">
        <summary>{t('Show as a table', 'அட்டவணையாகக் காட்டு')}</summary>
        <div className="sys-table-scroll" tabIndex={0} role="region" aria-label={t('Readings per day, as a table', 'நாள்தோறும் வாசிப்புகள், அட்டவணையாக')}>
          <table>
            <thead><tr><th scope="col">{t('Day', 'நாள்')}</th><th scope="col">{t('Read', 'வாசிப்பு')}</th><th scope="col">{t('Translated', 'மொழிபெயர்ப்பு')}</th></tr></thead>
            <tbody>
              {[...days].reverse().map(d => (
                <tr key={d.day}><th scope="row">{dayLabel(d.day, lang, true)}</th><td>{num(d.read, lang)}</td><td>{num(d.ai, lang)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}

// ── Account activity ─────────────────────────────────────────────────────

function describe(e, t) {
  const who = e.actor_name || t('Someone', 'ஒருவர்')
  const whom = e.target_name || t('a deleted account', 'நீக்கப்பட்ட ஒரு கணக்கு')
  switch (e.action) {
    case 'server.started': return t(`The server started${e.detail ? ` (version ${e.detail})` : ''}`, `சேவையகம் தொடங்கியது${e.detail ? ` (பதிப்பு ${e.detail})` : ''}`)
    case 'account.created': return t(`${who} made an account`, `${who} கணக்கை உருவாக்கினார்`)
    case 'admin.signed_in': return e.detail === 'password and code'
      ? t(`${who} signed in with a password and a code`, `${who} கடவுச்சொல்லும் குறியீடும் கொண்டு உள்நுழைந்தார்`)
      : t(`${who} signed in`, `${who} உள்நுழைந்தார்`)
    case 'admin.signin_failed': return t(`A wrong password was tried for ${whom}`, `${whom} கணக்கிற்குத் தவறான கடவுச்சொல் முயலப்பட்டது`)
    case 'password.changed': return t(`${who} changed their password`, `${who} தம் கடவுச்சொல்லை மாற்றினார்`)
    case 'password.reset': return t(`${whom} set a new password from an emailed link`, `${whom} மின்னஞ்சல் இணைப்பிலிருந்து புதிய கடவுச்சொல்லை அமைத்தார்`)
    case 'signout.everywhere': return t(`${who} signed out on every device`, `${who} எல்லாச் சாதனங்களிலிருந்தும் வெளியேறினார்`)
    case 'account.deleted': return t('An account was deleted by its owner', 'ஒரு கணக்கு அதன் உரிமையாளரால் நீக்கப்பட்டது')
    case 'twostep.on': return t(`${who} turned on two-step sign-in`, `${who} இரண்டு-படி உள்நுழைவை இயக்கினார்`)
    case 'twostep.off': return t(`${who} turned off two-step sign-in`, `${who} இரண்டு-படி உள்நுழைவை நிறுத்தினார்`)
    case 'user.created': return e.detail === 'admin'
      ? t(`${who} made an administrator account for ${whom}`, `${who} ${whom} அவர்களுக்கு நிர்வாகிக் கணக்கை உருவாக்கினார்`)
      : t(`${who} made an account for ${whom}`, `${who} ${whom} அவர்களுக்குக் கணக்கை உருவாக்கினார்`)
    case 'user.role': return e.detail === 'admin'
      ? t(`${who} made ${whom} an administrator`, `${who} ${whom} அவர்களை நிர்வாகி ஆக்கினார்`)
      : t(`${who} made ${whom} a reader`, `${who} ${whom} அவர்களை வாசகர் ஆக்கினார்`)
    case 'user.blocked': return t(`${who} blocked ${whom}`, `${who} ${whom} அவர்களைத் தடுத்தார்`)
    case 'user.unblocked': return t(`${who} unblocked ${whom}`, `${who} ${whom} அவர்களின் தடையை நீக்கினார்`)
    case 'user.password_set': return t(`${who} set a new password for ${whom}`, `${who} ${whom} அவர்களுக்குப் புதிய கடவுச்சொல்லை அமைத்தார்`)
    case 'user.twostep_reset': return t(`${who} turned off two-step sign-in for ${whom}`, `${who} ${whom} அவர்களின் இரண்டு-படி உள்நுழைவை நிறுத்தினார்`)
    case 'user.deleted': return t(`${who} deleted an account`, `${who} ஒரு கணக்கை நீக்கினார்`)
    case 'report.resolved': return t(`${who} resolved report ${e.detail}`, `${who} புகார் ${e.detail} ஐத் தீர்த்தார்`)
    case 'report.dismissed': return t(`${who} dismissed report ${e.detail}`, `${who} புகார் ${e.detail} ஐ நிராகரித்தார்`)
    case 'report.reopened': return t(`${who} reopened report ${e.detail}`, `${who} புகார் ${e.detail} ஐ மீண்டும் திறந்தார்`)
    default: return e.action
  }
}

const TONE = { 'admin.signin_failed': 'warn', 'user.blocked': 'warn', 'user.deleted': 'warn', 'account.deleted': 'warn', 'server.started': 'quiet' }

function Activity() {
  const { t, lang } = useLang()
  const [events, setEvents] = useState(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const load = useCallback(async before => {
    setBusy(true); setError(null)
    try {
      const { events: got } = await listActivity(before)
      setEvents(old => (before && old ? [...old, ...got] : got))
      setMore(got.length === 100)
    } catch (e) { setError(e.message) }
    setBusy(false)
  }, [])
  useEffect(() => { load() }, [load])
  return (
    <section className="wsp-card sys-card" aria-labelledby="sys-activity">
      <h2 id="sys-activity" className="sys-h">{t('Account activity', 'கணக்கு நடவடிக்கைகள்')}</h2>
      <p className="sys-lede">{t('Sign-ups, administrators’ sign-ins, password and two-step changes, and what administrators changed. Kept for a year; a deleted account’s name is removed.',
        'பதிவுகள், நிர்வாகிகளின் உள்நுழைவுகள், கடவுச்சொல் மற்றும் இரண்டு-படி மாற்றங்கள், நிர்வாகிகள் செய்த மாற்றங்கள். ஓராண்டு வைக்கப்படும்; நீக்கப்பட்ட கணக்கின் பெயர் அகற்றப்படும்.')}</p>
      {error && <div className="adm-error" role="alert"><span>{error}</span><button type="button" className="wsp-btn wsp-btn--small" onClick={() => load()}>{t('Try again', 'மீண்டும் முயல்க')}</button></div>}
      {!events && !error && <div className="adm-loading"><span className="wsp-spin" aria-hidden="true" />{t('Loading…', 'ஏற்றப்படுகிறது…')}</div>}
      {events && events.length === 0 && <div className="adm-empty"><strong>{t('Nothing yet', 'இன்னும் எதுவும் இல்லை')}</strong></div>}
      {events && events.length > 0 && (
        <ol className="sys-events">
          {events.map(e => (
            <li key={e.id} className={TONE[e.action] ? `is-${TONE[e.action]}` : undefined}>
              <span className="sys-dot" aria-hidden="true" />
              <p>{describe(e, t)}</p>
              <time dateTime={e.at} title={fmtDate(e.at, lang, true)}>{fmtDate(e.at, lang, true)}</time>
            </li>
          ))}
        </ol>
      )}
      {more && <button type="button" className="wsp-btn wsp-btn--small sys-more" disabled={busy} onClick={() => load(events[events.length - 1].id)}>{busy ? t('Loading…', 'ஏற்றப்படுகிறது…') : t('Show older', 'பழையவற்றைக் காட்டு')}</button>}
    </section>
  )
}

// ── Errors in visitors' browsers ─────────────────────────────────────────

const KIND = {
  error: ['Script error', 'நிரல் பிழை'],
  rejection: ['Unhandled failure', 'கையாளப்படாத தோல்வி'],
  render: ['Page stopped', 'பக்கம் நின்றது'],
  chunk: ['File missing', 'கோப்பு இல்லை'],
  webgl: ['3D scene', '3D காட்சி'],
}

function BrowserErrors({ onCleared }) {
  const { t, lang } = useLang()
  const [errors, setErrors] = useState(null)
  const [error, setError] = useState(null)
  const [asking, setAsking] = useState(false)
  const [toast, notify] = useToast()
  const load = useCallback(async () => {
    setError(null)
    try { setErrors((await listBrowserErrors()).errors) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])
  const clear = async () => {
    try {
      await clearBrowserErrors()
      setErrors([]); onCleared?.()
      notify(t('Cleared.', 'அழிக்கப்பட்டது.'))
    } catch (e) { notify(e.message, false) }
    setAsking(false)
  }
  return (
    <section className="wsp-card sys-card" aria-labelledby="sys-errors">
      <div className="sys-card-head">
        <h2 id="sys-errors" className="sys-h">{t('Errors in visitors’ browsers', 'பார்வையாளர்களின் உலாவிகளில் பிழைகள்')}</h2>
        {errors?.length > 0 && <button type="button" className="wsp-btn wsp-btn--small" onClick={() => setAsking(true)}>{t('Clear all', 'அனைத்தையும் அழி')}</button>}
      </div>
      <p className="sys-lede">{t('Sent by the site itself when something fails on a visitor’s phone or computer: the message and the browser, nothing personal. The same error is shown once, with a count. Kept for 30 days.',
        'பார்வையாளரின் கைபேசியிலோ கணினியிலோ ஏதேனும் தோல்வியுற்றால் தளமே அனுப்புகிறது: செய்தியும் உலாவியும் மட்டும், தனிப்பட்ட எதுவும் இல்லை. ஒரே பிழை எண்ணிக்கையுடன் ஒருமுறை காட்டப்படும். 30 நாள்கள் வைக்கப்படும்.')}</p>
      {error && <div className="adm-error" role="alert"><span>{error}</span><button type="button" className="wsp-btn wsp-btn--small" onClick={load}>{t('Try again', 'மீண்டும் முயல்க')}</button></div>}
      {!errors && !error && <div className="adm-loading"><span className="wsp-spin" aria-hidden="true" />{t('Loading…', 'ஏற்றப்படுகிறது…')}</div>}
      {errors && errors.length === 0 && (
        <div className="adm-empty"><strong>{t('No errors', 'பிழைகள் இல்லை')}</strong><p>{t('Nothing has gone wrong in visitors’ browsers lately.', 'அண்மையில் பார்வையாளர்களின் உலாவிகளில் எதுவும் தவறவில்லை.')}</p></div>
      )}
      {errors && errors.length > 0 && (
        <ul className="sys-errors">
          {errors.map(e => (
            <li key={e.id}>
              <details>
                <summary>
                  <span className={`adm-badge sys-kind is-${e.kind}`}>{t(...(KIND[e.kind] || [e.kind, e.kind]))}</span>
                  <code className="sys-msg">{e.message}</code>
                  <span className="sys-count">{e.count > 1 ? t(`${num(e.count, lang)} times`, `${num(e.count, lang)} முறை`) : t('once', 'ஒருமுறை')}</span>
                </summary>
                <dl className="sys-error-facts">
                  <dt>{t('Last', 'கடைசியாக')}</dt><dd>{fmtDate(e.last_at, lang, true)}</dd>
                  <dt>{t('First', 'முதலில்')}</dt><dd>{fmtDate(e.first_at, lang, true)}</dd>
                  {e.browser && <><dt>{t('Browser', 'உலாவி')}</dt><dd>{e.browser}</dd></>}
                  {e.page && <><dt>{t('Page', 'பக்கம்')}</dt><dd>{e.page}</dd></>}
                  {e.release && <><dt>{t('Site version', 'தளப் பதிப்பு')}</dt><dd>{e.release}</dd></>}
                </dl>
                {(e.stack || e.source) && <pre className="sys-stack">{e.stack || e.source}</pre>}
              </details>
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <ConfirmDialog title={t('Clear all browser errors?', 'உலாவிப் பிழைகள் அனைத்தையும் அழிக்கவா?')}
          confirmLabel={t('Clear all', 'அனைத்தையும் அழி')} onConfirm={clear} onClose={() => setAsking(false)}>
          <p>{t('Clear them once they are fixed: an error that happens again comes back here.', 'சரிசெய்த பிறகு அழியுங்கள்: மீண்டும் நேரும் பிழை இங்கே திரும்ப வரும்.')}</p>
        </ConfirmDialog>
      )}
      {toast}
    </section>
  )
}

// ── The page ─────────────────────────────────────────────────────────────

export default function AdminSystem() {
  const { t, lang } = useLang()
  const [s, setS] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    setError(null)
    try { setS(await systemStatus()) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])
  // the models finish warming up a little after a restart: look again then
  useEffect(() => {
    if (!s || s.models?.ready !== false) return
    const id = setTimeout(load, 10000)
    return () => clearTimeout(id)
  }, [s, load])

  const m = s?.models, c = s?.counts, b = s?.backup
  const backupAge = b?.at ? (Date.now() - new Date(b.at).getTime()) / 86400000 : null
  const freeLow = s?.storage?.disk_free_bytes != null && s.storage.disk_free_bytes < 2e9
  const month = s?.usage_30d || []
  const sum = k => month.reduce((a, d) => a + d[k], 0)

  return (
    <AdminPage
      title={t('System', 'அமைப்பு')}
      lede={t('The state of the server and how the site is used. Problems show in red; each says what to do.',
        'சேவையகத்தின் நிலையும் தளத்தின் பயன்பாடும். சிக்கல்கள் சிவப்பில் தெரியும்; ஒவ்வொன்றும் என்ன செய்ய வேண்டும் என்று சொல்லும்.')}
      actions={<button type="button" className="wsp-btn wsp-btn--small" onClick={load}>{t('Refresh', 'புதுப்பி')}</button>}
    >
      {error && <div className="adm-error" role="alert"><span>{error}</span><button type="button" className="wsp-btn wsp-btn--small" onClick={load}>{t('Try again', 'மீண்டும் முயல்க')}</button></div>}
      {!s && !error && <div className="adm-loading"><span className="wsp-spin" aria-hidden="true" />{t('Loading…', 'ஏற்றப்படுகிறது…')}</div>}
      {s && (
        <>
          <h2 className="sys-section">{t('Services', 'சேவைகள்')}</h2>
          <div className="sys-services"><Stats items={[
            {
              label: t('Reading models', 'வாசிப்பு மாதிரிகள்'),
              value: !m.loaded ? t('Not loaded', 'ஏற்றப்படவில்லை') : m.ready ? t('Ready', 'தயார்') : t('Warming up', 'தயாராகிறது'),
              tone: !m.loaded ? 'warn' : m.ready ? 'good' : undefined,
              sub: !m.loaded ? t('Run backend/selfcheck.py on the server', 'சேவையகத்தில் backend/selfcheck.py ஐ இயக்குங்கள்')
                : m.typical_seconds != null ? t(`About ${Math.round(m.typical_seconds)} s a reading · ${m.threads} cores`, `ஒரு வாசிப்புக்குச் சுமார் ${Math.round(m.typical_seconds)} வி · ${m.threads} கோர்கள்`)
                  : t(`${m.threads} of ${m.cores} cores per reading`, `ஒரு வாசிப்புக்கு ${m.cores} இல் ${m.threads} கோர்கள்`),
            },
            {
              label: t('Translation', 'மொழிபெயர்ப்பு'),
              value: s.services.translation ? t('On', 'இயக்கத்தில்') : t('Off', 'நிறுத்தத்தில்'),
              tone: s.services.translation ? 'good' : 'warn',
              sub: s.services.translation ? t(`${num(c.cached_translations, lang)} kept for reuse`, `${num(c.cached_translations, lang)} மீண்டும் பயன்படுத்த வைக்கப்பட்டுள்ளன`)
                : t('Set GEMINI_API_KEY in backend/.env', 'backend/.env இல் GEMINI_API_KEY ஐ அமையுங்கள்'),
            },
            {
              label: t('Email', 'மின்னஞ்சல்'),
              value: s.services.email ? t('On', 'இயக்கத்தில்') : t('Off', 'நிறுத்தத்தில்'),
              tone: s.services.email ? 'good' : 'warn',
              sub: s.services.email ? t('Password-reset links are sent', 'கடவுச்சொல் மீட்பு இணைப்புகள் அனுப்பப்படும்')
                : t('No “Forgot password?” until SMTP is set', 'SMTP அமைக்கும் வரை “கடவுச்சொல் மறந்ததா?” இல்லை'),
            },
            {
              label: t('Last backup', 'கடைசி காப்புப்பிரதி'),
              value: b?.at ? ago(b.at, t) : t('None yet', 'இன்னும் இல்லை'),
              tone: backupAge == null || backupAge > 2 ? 'warn' : 'good',
              sub: b?.at ? t(`${num(b.accounts, lang)} accounts, ${num(b.readings, lang)} readings`, `${num(b.accounts, lang)} கணக்குகள், ${num(b.readings, lang)} வாசிப்புகள்`)
                : t('Schedule deploy/backup.sh every night', 'deploy/backup.sh ஐ ஒவ்வோர் இரவும் இயங்க அமையுங்கள்'),
            },
            {
              label: t('Disk free', 'வட்டில் இடம்'),
              value: bytes(s.storage.disk_free_bytes, t),
              tone: freeLow ? 'warn' : undefined,
              sub: t(`Database ${bytes(s.storage.database_bytes, t)}`, `தரவுத்தளம் ${bytes(s.storage.database_bytes, t)}`),
            },
            {
              label: t('Running for', 'இயங்கும் நேரம்'),
              value: span(s.uptime_seconds, t),
              sub: [s.version && t(`Version ${s.version}`, `பதிப்பு ${s.version}`), m.failed_since_start ? t(`${m.failed_since_start} readings failed`, `${m.failed_since_start} வாசிப்புகள் தோல்வி`) : null,
                s.environment !== 'production' ? t('Not in production mode', 'உற்பத்தி நிலையில் இல்லை') : null].filter(Boolean).join(' · ') || undefined,
              tone: m.failed_since_start || s.environment !== 'production' ? 'warn' : undefined,
            },
          ]} /></div>

          <h2 className="sys-section">{t('Use', 'பயன்பாடு')}</h2>
          <Stats items={[
            { label: t('Read, 30 days', 'வாசிப்புகள், 30 நாள்'), value: num(sum('read'), lang) },
            { label: t('Translated, 30 days', 'மொழிபெயர்ப்புகள், 30 நாள்'), value: num(sum('ai'), lang) },
            { label: t('Accounts', 'கணக்குகள்'), value: num(c.accounts, lang), sub: t(`${num(c.new_30d, lang)} new, ${num(c.active_30d, lang)} signed in, in 30 days`, `30 நாளில் ${num(c.new_30d, lang)} புதியவை, ${num(c.active_30d, lang)} உள்நுழைந்தவை`) },
            { label: t('Two-step sign-in', 'இரண்டு-படி உள்நுழைவு'), value: num(c.two_step, lang), sub: t(`${num(c.admins, lang)} administrators · ${num(c.blocked, lang)} blocked`, `${num(c.admins, lang)} நிர்வாகிகள் · ${num(c.blocked, lang)} தடுக்கப்பட்டவை`) },
            { label: t('Saved readings', 'சேமித்த வாசிப்புகள்'), value: num(c.saved_readings, lang) },
            { label: t('Open reports', 'திறந்த புகார்கள்'), value: num(c.open_reports, lang), tone: c.open_reports ? 'warn' : undefined },
          ]} />
          <section className="wsp-card sys-card" aria-label={t('Readings per day', 'நாள்தோறும் வாசிப்புகள்')}>
            <DailyChart days={month} />
          </section>
        </>
      )}
      <div className="sys-two">
        <BrowserErrors onCleared={load} />
        <Activity />
      </div>
    </AdminPage>
  )
}
