// One reading, ready to copy, share or print: from a fresh result (the
// workspace) or from a saved reading (the lists of readings). The reading sheet
// (ReadingSheet.jsx) and the actions under a reading (ReadingActions.jsx) both
// take this shape.
//
//   { id, title, name, date, place, notes, scope, carved, modern,
//     meaningTa, meaningEn, noteTa, noteEn, lines: [{ label, tamil, modern, english }],
//     photo (an address to show now), photoId (a saved reading whose photo is kept) }

export const siteUrl = () => (typeof location !== 'undefined' ? `${location.origin}/` : '')

export function fromResult(result, { scope = '', photo = null, details = {} } = {}) {
  const carved = result.carved || result.raw || ''
  const byLine = result.lineBreakdown?.length
    ? result.lineBreakdown.map(l => ({ tamil: l.epigraphic_text, modern: l.modern_meaning, english: l.english_translation }))
    : (result.lines || []).map(l => ({ tamil: l.text }))
  return {
    id: result.readingId || null,
    title: details.title || '',
    place: details.place || '',
    notes: details.notes || '',
    name: result.name || '',
    date: new Date(result.at || Date.now()),
    scope,
    carved,
    modern: result.modern && result.modern !== result.carved ? result.modern : '',
    meaningTa: result.failed ? '' : result.meaningTa || '',
    meaningEn: result.failed ? '' : result.meaningEn || result.english || '',
    noteTa: result.noteTa || '',
    noteEn: result.noteEn || (result.noteTa ? '' : result.note || ''),
    lines: byLine.length > 1 ? byLine.map((l, i) => ({ ...l, label: result.labels?.[i] ?? i + 1 })) : [],
    photo,
    photoId: !photo && result.hasPhoto ? result.readingId : null,
  }
}

export function fromSaved(r) {
  const carved = r.reading || ''
  return {
    id: r.id,
    title: r.title || '',
    place: r.place || '',
    notes: r.notes || '',
    name: r.filename || '',
    date: new Date(r.created_at),
    scope: '',
    carved,
    modern: r.modern_tamil && r.modern_tamil !== carved ? r.modern_tamil : '',
    meaningTa: r.meaning_ta || '',
    meaningEn: r.english || '',
    noteTa: '',
    noteEn: '',
    lines: [],
    photo: null,
    photoId: r.has_photo ? r.id : null,
  }
}

export function sheetDate(d, lang = 'en') {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(lang === 'ta' ? 'ta-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(d)
}

// The reading as plain text, in both languages: to paste into a message, a
// document or an email.
export function sheetText(s, { withLink = true } = {}) {
  const parts = []
  const head = s.title || 'A Tamil inscription, read · படித்த தமிழ்க் கல்வெட்டு'
  const where = [s.place, sheetDate(s.date)].filter(Boolean).join(' · ')
  parts.push(where ? `${head}\n${where}` : head)
  if (s.carved) parts.push(`As carved · கல்லில் உள்ளபடி\n${s.carved}`)
  if (s.modern) parts.push(`In modern Tamil · இன்றைய தமிழில்\n${s.modern}`)
  if (s.meaningTa || s.meaningEn) parts.push(['Meaning · பொருள்', s.meaningTa, s.meaningEn].filter(Boolean).join('\n'))
  if (s.notes) parts.push(`Notes · குறிப்புகள்\n${s.notes}`)
  parts.push('A machine reading: have it checked by an epigraphist before you cite it.\nஇது மென்பொருள் தந்த முடிவு: மேற்கோள் காட்டும் முன் ஒரு கல்வெட்டு அறிஞரிடம் சரிபார்த்துக்கொள்ளுங்கள்.')
  if (withLink) parts.push(`Tamil Inscription Reading System, CICT · ${siteUrl()}`)
  return parts.join('\n\n')
}

// Copies text, also where the clipboard API is missing (an address without
// https, an older browser): the text is selected in a hidden box and copied.
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
  } catch { /* fall through to the older way */ }
  const box = document.createElement('textarea')
  box.value = text
  box.setAttribute('readonly', '')
  Object.assign(box.style, { position: 'fixed', top: '0', left: '0', opacity: '0', pointerEvents: 'none' })
  document.body.appendChild(box)
  box.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  box.remove()
  return ok
}
