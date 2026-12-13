import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { SITE } from '../site'
import { readingPhoto } from '../auth'
import { sheetDate, siteUrl } from './sheet'
import '../theme/sheet.css'

// The reading sheet: one page to print, or to keep as a PDF (the browser's
// own "Save as PDF" in its print dialog, so the Tamil is set by the browser's
// own text shaping, letter for letter as on screen). The Institute's name at
// the top, then the reading's title, place and date, the photo, the Tamil as
// carved and in modern spelling, what it says in Tamil and in English side by
// side, each line, the reader's notes, and the reminder that it is a machine
// reading. It is in both languages whatever the site's language.
//
// The sheet is drawn only for printing: into a box of its own at the end of
// the page, the only thing the print styles let through (theme/sheet.css),
// and taken away once the print dialog closes.

function Sheet({ s }) {
  const date = sheetDate(s.date)
  const dateTa = sheetDate(s.date, 'ta')
  const lines = s.lines.length <= 16 ? s.lines : []
  const withEnglish = lines.some(l => l.english)
  return (
    <article className="rs">
      <header className="rs-head">
        <img className="rs-emblem" src="/images/cict-emblem.webp" alt="" />
        <div>
          <p className="rs-inst">{SITE.institution.en}</p>
          <p className="rs-inst-ta" lang="ta">{SITE.institution.ta}</p>
          <p className="rs-portal">{SITE.portal.en} · <span lang="ta">{SITE.portal.ta}</span></p>
        </div>
      </header>

      <section className="rs-title">
        <h1>{s.title || s.name || 'A Tamil inscription'}</h1>
        {!s.title && !s.name && <p className="rs-title-ta" lang="ta">படித்த தமிழ்க் கல்வெட்டு</p>}
        <dl className="rs-facts">
          {s.place && <div><dt>Place · <span lang="ta">இடம்</span></dt><dd>{s.place}</dd></div>}
          {date && <div><dt>Read on · <span lang="ta">படித்த நாள்</span></dt><dd>{date}{dateTa && dateTa !== date ? <span lang="ta"> · {dateTa}</span> : null}</dd></div>}
          {s.scope && <div><dt>What was read · <span lang="ta">படித்தது</span></dt><dd>{s.scope}</dd></div>}
          {s.title && s.name && <div><dt>Photo · <span lang="ta">படம்</span></dt><dd>{s.name}</dd></div>}
        </dl>
      </section>

      {s.photo && <figure className="rs-photo"><img src={s.photo} alt="" /></figure>}

      {s.carved && (
        <section className="rs-block">
          <h2>As carved · <span lang="ta">கல்லில் உள்ளபடி</span></h2>
          <p className="rs-carved" lang="ta">{s.carved}</p>
        </section>
      )}
      {s.modern && (
        <section className="rs-block">
          <h2>In modern Tamil · <span lang="ta">இன்றைய தமிழில்</span></h2>
          <p className="rs-modern" lang="ta">{s.modern}</p>
        </section>
      )}

      <section className="rs-block">
        <h2>Meaning · <span lang="ta">பொருள்</span></h2>
        {s.meaningTa || s.meaningEn ? (
          <div className="rs-bi">
            {s.meaningTa && <div><h3 lang="ta">தமிழில்</h3><p lang="ta">{s.meaningTa}</p></div>}
            {s.meaningEn && <div><h3>In English</h3><p lang="en">{s.meaningEn}</p></div>}
          </div>
        ) : (
          <p className="rs-none">The meaning was not available when this was read. · <span lang="ta">படித்தபோது பொருள் கிடைக்கவில்லை.</span></p>
        )}
      </section>

      {(s.noteTa || s.noteEn) && (
        <section className="rs-block rs-block--quiet">
          <h2>About this inscription · <span lang="ta">இந்தக் கல்வெட்டைப் பற்றி</span></h2>
          <div className="rs-bi">
            {s.noteTa && <div><p lang="ta">{s.noteTa}</p></div>}
            {s.noteEn && <div><p lang="en">{s.noteEn}</p></div>}
          </div>
        </section>
      )}

      {lines.length > 1 && (
        <section className="rs-block">
          <h2>Line by line · <span lang="ta">வரி வரியாக</span></h2>
          <table className="rs-lines">
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <th scope="row">{l.label}</th>
                  <td lang="ta">{l.tamil}{l.modern && l.modern !== l.tamil ? <span className="rs-lines-mod">{l.modern}</span> : null}</td>
                  {withEnglish && <td lang="en">{l.english || '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {s.notes && (
        <section className="rs-block">
          <h2>Notes · <span lang="ta">குறிப்புகள்</span></h2>
          <p className="rs-notes">{s.notes}</p>
        </section>
      )}

      <footer className="rs-foot">
        <p className="rs-draft">
          <strong>A machine reading, a draft.</strong> Have it checked by an epigraphist before you cite it.
          <span lang="ta"> இது மென்பொருள் தந்த வரைவு. மேற்கோள் காட்டும் முன் ஒரு கல்வெட்டு அறிஞரிடம் சரிபார்த்துக்கொள்ளுங்கள்.</span>
        </p>
        <p className="rs-site">{SITE.portal.en} · {siteUrl().replace(/\/$/, '')}</p>
      </footer>
    </article>
  )
}

let current = null

/** Prints a reading (sheet.js's shape): the sheet goes up, the print dialog opens, the sheet goes. */
export async function printSheet(s) {
  current?.()
  let photo = s.photo
  if (!photo && s.photoId) photo = await readingPhoto(s.photoId).catch(() => null)
  const host = document.createElement('div')
  host.className = 'rs-print'
  document.body.appendChild(host)
  const root = createRoot(host)
  flushSync(() => root.render(<Sheet s={{ ...s, photo }} />))
  document.documentElement.classList.add('is-printing-sheet')
  await Promise.all([...host.querySelectorAll('img')].map(img => (img.decode ? img.decode().catch(() => {}) : null)))
  await document.fonts?.ready?.catch?.(() => {})
  const done = () => {
    if (current !== done) return
    current = null
    window.removeEventListener('afterprint', done)
    document.documentElement.classList.remove('is-printing-sheet')
    root.unmount()
    host.remove()
  }
  current = done
  window.addEventListener('afterprint', done)
  window.print()
}
