// Saved readings, grouped by the day they were made (Today, Yesterday, then
// the date), for the phone site's Readings tab and the desktop workspace.

const dayKey = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

function formats(lang) {
  const locale = lang === 'ta' ? 'ta-IN' : 'en-IN'
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' })
  const day = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const dayYear = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' })
  return { time: d => time.format(d), day: d => (d.getFullYear() === new Date().getFullYear() ? day : dayYear).format(d) }
}

/** [{ key, label, items: [{ r, when }] }], newest first, as the list came. */
export function groupByDay(list, t, lang) {
  const f = formats(lang)
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const groups = []
  for (const r of list) {
    const d = new Date(r.created_at)
    const known = !Number.isNaN(d.getTime())
    const key = known ? dayKey(d) : 'unknown'
    let g = groups[groups.length - 1]
    if (!g || g.key !== key) {
      const label = !known ? t('Earlier', 'முன்பு')
        : key === dayKey(today) ? t('Today', 'இன்று')
          : key === dayKey(yesterday) ? t('Yesterday', 'நேற்று')
            : f.day(d)
      g = { key, label, items: [] }
      groups.push(g)
    }
    g.items.push({ r, when: known ? f.time(d) : '' })
  }
  return groups
}

/** The texts of a saved reading: modern Tamil only where it differs, and the
 *  everyday-Tamil meaning where one was made (readings kept before it have none). */
export function readingTexts(r) {
  const tamil = r.reading || ''
  const modern = r.modern_tamil && r.modern_tamil !== tamil ? r.modern_tamil : ''
  return { tamil, modern, meaning: r.meaning_ta || '', english: r.english || '' }
}
