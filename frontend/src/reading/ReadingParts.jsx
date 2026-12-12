import { useMemo, useState } from 'react'
import { useLang } from '../i18n'
import ReportReading from './ReportReading'

// the report form (ReportReading.jsx) in the workspace's style
const REPORT_LOOK = {
  wrap: 'wsp-report', open: 'wsp-report-open', form: 'wsp-report-form', title: 'wsp-report-title', kinds: 'wsp-report-kinds', kind: 'wsp-report-kind',
  field: 'wsp-report-field', hint: 'wsp-report-hint', error: 'wsp-report-error', ok: 'wsp-report-ok', actions: 'wsp-report-actions',
  btn: 'wsp-btn wsp-btn--small', primary: 'wsp-btn wsp-btn--primary wsp-btn--small',
}

// The pieces of a reading, for the workspace: the result (the steps while it
// is read are a page of their own, in Workspace.jsx). The result is one card: what was read and what to do next at the
// top; the Tamil (as read, and what it says in everyday Tamil) beside the
// English, so the meaning is in view at once; then what the meaning covers, a note on the
// inscription, and each line on its own row.

function graphemes(text) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    return [...new Intl.Segmenter('ta', { granularity: 'grapheme' }).segment(text)].map(s => s.segment)
  }
  return Array.from(text)
}

// Text that appears letter by letter.
export function Reveal({ text, className, lang }) {
  const parts = useMemo(() => graphemes(text || ''), [text])
  if (parts.length > 400) return <p className={`${className} reveal-all`} lang={lang}>{text}</p>
  // The whole text lands within ~1.6 s however long it is.
  const step = Math.min(18, 1600 / Math.max(1, parts.length))
  return (
    <p className={className} lang={lang} aria-label={text}>
      {parts.map((ch, i) => (
        <span key={i} aria-hidden="true" className="reveal-ch" style={{ '--d': `${Math.round(i * step)}ms` }}>{ch}</span>
      ))}
    </p>
  )
}

export function CopyButton({ text, label }) {
  const { t } = useLang()
  const [done, setDone] = useState(false)
  if (!text) return null
  return (
    <button type="button" className={`wsp-copy${done ? ' is-done' : ''}`} onClick={() => navigator.clipboard?.writeText(text).then(() => {
      setDone(true); setTimeout(() => setDone(false), 1800)
    })}>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        {done
          ? <path d="M3.5 8.5l3 3 6-7" />
          : <><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.5" /></>}
      </svg>
      <span>{done ? t('Copied', 'நகலெடுக்கப்பட்டது') : label}</span>
    </button>
  )
}

// What the meaning covers: only the lines (or part) that were read. The
// inscription goes on beyond them, so the meaning may change with its context.
export function ContextNote({ result }) {
  const { t } = useLang()
  const n = result.labels?.length || 0
  const text = result.choice === 'lines'
    ? t(`This is the meaning of the ${n === 1 ? 'line' : 'lines'} you selected. It may vary with the context, since the inscription continues beyond ${n === 1 ? 'it' : 'them'} on the rest of the wall.`,
      'இது நீங்கள் தேர்வு செய்த வரிகளின் பொருள். கல்வெட்டு இந்த வரிகளைத் தாண்டியும் சுவரில் தொடர்வதால், முழுச் சூழலைப் பொறுத்து இந்தப் பொருள் மாறலாம்.')
    : result.choice === 'regions'
      ? t('This is the meaning of the part you marked. It may vary with the context of the whole inscription.',
        'இது நீங்கள் குறித்த பகுதியின் பொருள். முழுக் கல்வெட்டின் சூழலைப் பொறுத்து இந்தப் பொருள் மாறலாம்.')
      : t('This is the meaning of the part of the inscription in your photo. It may vary with the context, since the lines continue beyond the edges of the picture.',
        'இது உங்கள் படத்தில் உள்ள கல்வெட்டுப் பகுதியின் பொருள். வரிகள் படத்தின் ஓரங்களைத் தாண்டியும் தொடர்வதால், சூழலைப் பொறுத்து இந்தப் பொருள் மாறலாம்.')
  return (
    <p className="wsp-context" role="note">
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8" /><path d="M10 9v5M10 6.2v.1" /></svg>
      <span>{text}</span>
    </p>
  )
}

// What the inscription says, in everyday Tamil: whole, certain sentences only
// (backend/meaning.py), so this says so when none could be made. Shown once a
// translation came back; a reading kept from before has no meaning to show.
export function hasMeaningTa(result) {
  return !result.failed && typeof result.meaningTa === 'string'
}

export function noMeaningTa(t) {
  return t('No whole sentence could be made with certainty from this part, so no everyday meaning is given.',
    'இந்தப் பகுதியிலிருந்து உறுதியான முழு வாக்கியம் எதுவும் அமையவில்லை; அதனால் எளிய தமிழ்ப் பொருள் தரப்படவில்லை.')
}

function PaneHead({ title, copy }) {
  const { t } = useLang()
  return (
    <div className="wsp-pane-head">
      <h3>{title}</h3>
      <CopyButton text={copy} label={t('Copy', 'நகலெடு')} />
    </div>
  )
}

// scope: what was read, in words ("lines 2, 3"); actions: what to do next
export function ReadingResult({ result, scope, actions, onRetryTranslation }) {
  const { t } = useLang()
  const tamil = result.carved || result.raw
  const modern = result.modern && result.modern !== result.carved ? result.modern : ''
  // each line on its own: the service's per-line reading, or the characters as read
  const byLine = result.lineBreakdown?.length
    ? result.lineBreakdown.map(l => ({ tamil: l.epigraphic_text, modern: l.modern_meaning, english: l.english_translation }))
    : (result.lines || []).map(l => ({ tamil: l.text }))
  const withEnglish = byLine.some(l => l.english)
  return (
    <article className="wsp-result" aria-labelledby="wsp-result-title">
      <header className="wsp-result-head">
        <div className="wsp-result-titles">
          <p className="wsp-result-scope">
            <span className="wsp-result-tick" aria-hidden="true">
              <svg viewBox="0 0 16 16" focusable="false"><path d="M4 8.5l2.6 2.6L12 5.5" /></svg>
            </span>
            {t('Read', 'படித்தது')}: <strong>{scope}</strong>
          </p>
          <h2 id="wsp-result-title">{t('Your reading', 'படித்த முடிவு')}</h2>
        </div>
        {actions && <div className="wsp-actions">{actions}</div>}
      </header>

      <div className="wsp-result-main">
        <section className="wsp-pane wsp-pane--ta" aria-label={t('In Tamil', 'தமிழில்')}>
          <PaneHead title={t('Tamil, as read from the stone', 'கல்லில் உள்ளபடி')} copy={tamil} />
          <Reveal text={tamil} className="wsp-ta-carved" lang="ta" />
          {modern && (
            <div className="wsp-pane-sub">
              <PaneHead title={t('In modern Tamil', 'இன்றைய தமிழில்')} copy={modern} />
              <p className="wsp-ta-modern" lang="ta">{modern}</p>
            </div>
          )}
          {hasMeaningTa(result) && (
            <div className="wsp-meaning">
              <PaneHead title={t('Meaning, in everyday Tamil', 'எளிய தமிழில் பொருள்')} copy={result.meaningTa} />
              {result.meaningTa
                ? <p className="wsp-ta-meaning" lang="ta">{result.meaningTa}</p>
                : <p className="wsp-meaning-none">{noMeaningTa(t)}</p>}
            </div>
          )}
        </section>

        <section className="wsp-pane wsp-pane--en" aria-label={t('In English', 'ஆங்கிலத்தில்')}>
          <PaneHead title={t('In English', 'ஆங்கிலத்தில்')} copy={result.english} />
          {result.english
            ? <p className="wsp-en" lang="en">{result.english}</p>
            : result.failReason === 'limit' ? (
              <div className="wsp-unavailable">
                <p>{t('You have had the most translations allowed for one day. The Tamil beside it is as read from the stone; translations start again tomorrow.',
                  'ஒரு நாளுக்கான அதிகபட்ச மொழிபெயர்ப்புகளைப் பெற்றுவிட்டீர்கள். அருகில் உள்ள தமிழ் கல்லிலிருந்து படித்தபடியே உள்ளது; நாளை மீண்டும் மொழிபெயர்ப்பு கிடைக்கும்.')}</p>
              </div>
            ) : (
              <div className="wsp-unavailable">
                <p>{t('The English meaning is not available just now. The Tamil beside it is as read from the stone.',
                  'ஆங்கிலப் பொருள் இப்போது கிடைக்கவில்லை. அருகில் உள்ள தமிழ் கல்லிலிருந்து படித்தபடியே உள்ளது.')}</p>
                <button type="button" className="wsp-btn wsp-btn--small" onClick={onRetryTranslation}>
                  {t('Try again', 'மீண்டும் முயல்க')}
                </button>
              </div>
            )}
        </section>
      </div>

      <div className="wsp-result-body">
        <ContextNote result={result} />

        {result.note && (
          <section className="wsp-about">
            <h3>{t('About this inscription', 'இந்தக் கல்வெட்டைப் பற்றி')}</h3>
            <p>{result.note}</p>
          </section>
        )}

        {byLine.length > 1 && (
          <section className="wsp-bylines">
            <h3>{t('Line by line', 'வரி வரியாக')}</h3>
            <table className={`wsp-lines${withEnglish ? '' : ' is-ta-only'}`}>
              <thead>
                <tr>
                  <th scope="col">{t('Line', 'வரி')}</th>
                  <th scope="col">{t('Tamil', 'தமிழ்')}</th>
                  {withEnglish && <th scope="col">{t('English', 'ஆங்கிலம்')}</th>}
                </tr>
              </thead>
              <tbody>
                {byLine.map((l, i) => (
                  <tr key={i}>
                    <th scope="row"><span>{result.labels?.[i] ?? i + 1}</span></th>
                    <td lang="ta">
                      <span className="wsp-lines-ta">{l.tamil}</span>
                      {l.modern && l.modern !== l.tamil && <span className="wsp-lines-mod">{l.modern}</span>}
                    </td>
                    {withEnglish && <td className="wsp-lines-en" lang="en">{l.english || '—'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>

      <footer className="wsp-result-foot">
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 2.5l7.5 13.5h-15z" /><path d="M10 8v3.6M10 13.8v.1" /></svg>
        <p>{t('A machine reading. Have it checked by an epigraphist before you cite it.',
          'இது மென்பொருள் தந்த முடிவு. மேற்கோள் காட்டும் முன் ஒரு கல்வெட்டு அறிஞரிடம் சரிபார்த்துக்கொள்ளுங்கள்.')}</p>
      </footer>
      <ReportReading result={result} look={REPORT_LOOK} />
    </article>
  )
}
