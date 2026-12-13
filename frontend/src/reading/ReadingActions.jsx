import { useEffect, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { copyText, sheetText, siteUrl } from './sheet'

// What can be done with a reading, the same on a computer and on a phone:
// copy all of it (both languages), share it (the device's own share sheet,
// wherever the browser has one; otherwise an email), and print it or keep it
// as a PDF (the reading sheet). `sheet` is the reading in sheet.js's shape.

const ICONS = {
  copy: <><rect x="7" y="7" width="11" height="11" rx="2" /><path d="M14 4.5V4a1.5 1.5 0 0 0-1.5-1.5h-8A1.5 1.5 0 0 0 3 4v8a1.5 1.5 0 0 0 1.5 1.5H5" /></>,
  done: <path d="M5 10.5l3.4 3.4L15.5 6.5" />,
  share: <><circle cx="15" cy="4.5" r="2.2" /><circle cx="5" cy="10" r="2.2" /><circle cx="15" cy="15.5" r="2.2" /><path d="M7 9l6-3.3M7 11l6 3.3" /></>,
  mail: <><rect x="2.5" y="4.5" width="15" height="11" rx="1.8" /><path d="M3 5.5l7 5.2 7-5.2" /></>,
  print: <><path d="M5.5 7.5V2.5h9v5" /><rect x="2.5" y="7.5" width="15" height="7" rx="1.6" /><path d="M5.5 12h9v5.5h-9z" /></>,
}
const Icon = ({ name, className }) => (
  <svg className={className} viewBox="0 0 20 20" aria-hidden="true" focusable="false">{ICONS[name]}</svg>
)

const LOOKS = {
  wsp: { row: 'wsp-tools', btn: 'wsp-btn wsp-btn--small', icon: 'wsp-btn-icon', hidden: 'visually-hidden' },
  m: { row: 'm-tools', btn: 'm-btn m-btn--small m-tool', icon: 'm-icon', hidden: 'm-hidden' },
}

export default function ReadingActions({ sheet, look = 'wsp', label }) {
  const { t } = useLang()
  const L = LOOKS[look]
  const [copied, setCopied] = useState(null) // null | 'ok' | 'failed'
  const [printing, setPrinting] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const title = sheet.title || t('A Tamil inscription, read', 'படித்த தமிழ்க் கல்வெட்டு')

  const copy = async () => {
    const ok = await copyText(sheetText(sheet))
    setCopied(ok ? 'ok' : 'failed')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(null), 2200)
  }
  const share = () => navigator.share({ title, text: sheetText(sheet, { withLink: false }), url: siteUrl() }).catch(() => {})
  const mail = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(sheetText(sheet))}`
  const print = () => {
    if (printing) return
    setPrinting(true)
    import('./ReadingSheet')
      .then(m => m.printSheet(sheet))
      .catch(() => {})
      .finally(() => setPrinting(false))
  }

  return (
    <div className={L.row} role="group" aria-label={label || t('Keep or send this reading', 'இந்த முடிவை வைத்துக்கொள்ள அல்லது அனுப்ப')}>
      <button type="button" className={`${L.btn}${copied === 'ok' ? ' is-done' : ''}`} onClick={copy}>
        <Icon name={copied === 'ok' ? 'done' : 'copy'} className={L.icon} />
        {copied === 'ok' ? t('Copied', 'நகலெடுக்கப்பட்டது') : copied === 'failed' ? t('Could not copy', 'நகலெடுக்க முடியவில்லை') : t('Copy all', 'முழுவதும் நகலெடு')}
      </button>
      {canShare ? (
        <button type="button" className={L.btn} onClick={share}>
          <Icon name="share" className={L.icon} />{t('Share', 'பகிர்')}
        </button>
      ) : (
        <a className={L.btn} href={mail}>
          <Icon name="mail" className={L.icon} />{t('Email', 'மின்னஞ்சல்')}
        </a>
      )}
      <button type="button" className={L.btn} onClick={print} aria-busy={printing || undefined}>
        <Icon name="print" className={L.icon} />{t('Print or save as PDF', 'அச்சிடு / PDF ஆகச் சேமி')}
      </button>
      <span className={L.hidden} aria-live="polite">{copied === 'ok' ? t('The reading was copied.', 'முடிவு நகலெடுக்கப்பட்டது.') : ''}</span>
    </div>
  )
}
