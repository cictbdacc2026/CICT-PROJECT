import { useState, useMemo } from 'react'
import { useLang } from '../i18n'
import { LOW_CONFIDENCE } from '../constants'

export default function TranslationPanel({ words, hoveredWordId, onWordHover, corrections = {}, onWordClick }) {
  const { t } = useLang()
  const [searchQuery, setSearchQuery] = useState('')
  const [filterMode, setFilterMode] = useState('all') // 'all' | 'low_conf' | 'corrected'

  const isEdited = (w) => corrections[w.id] !== undefined
  const isLow = (w) => !isEdited(w) && Math.round((w.confidence || 0) * 100) < LOW_CONFIDENCE

  const lines = useMemo(() => {
    const groups = {}
    for (const w of words) {
      const char = corrections[w.id] ?? w.modern_tamil ?? '?'
      if (searchQuery && !char.includes(searchQuery) && !String(w.id).includes(searchQuery)) continue
      if (filterMode === 'low_conf' && !isLow(w)) continue
      if (filterMode === 'corrected' && !isEdited(w)) continue
      ;(groups[w.line ?? 1] ||= []).push(w)
    }
    return Object.keys(groups).map(Number).sort((a, b) => a - b)
      .map(n => [n, groups[n].sort((a, b) => (a.x || 0) - (b.x || 0))])
  }, [words, corrections, searchQuery, filterMode])

  const filters = [
    ['all', t('All', 'எல்லாம்'), words.length],
    ['low_conf', t('To check', 'சரிபார்க்க'), words.filter(isLow).length],
    ['corrected', t('Edited', 'திருத்தப்பட்டவை'), words.filter(isEdited).length],
  ]

  return (
    <section className="panel glyph-panel" aria-label={t('Characters', 'எழுத்துகள்')}>
      <div className="panel-header">
        <h3>{t('Characters', 'எழுத்துகள்')}</h3>
        {words.length > 0 && <span className="muted small">{t('Select one to correct it', 'திருத்த ஒன்றைத் தொடுங்கள்')}</span>}
      </div>

      {words.length > 0 && (
        <div className="glyph-tools">
          <input
            className="input"
            type="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('Search by character or number', 'எழுத்து அல்லது எண் மூலம் தேடுங்கள்')}
            aria-label={t('Search characters', 'எழுத்துகளைத் தேடு')}
          />
          <div className="btn-group">
            {filters.map(([key, label, count]) => (
              <button key={key} className="btn btn-sm" aria-pressed={filterMode === key} onClick={() => setFilterMode(key)}>
                {label} ({count})
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="glyph-list">
        {words.length === 0 && (
          <p className="muted small">{t('Characters appear here after the image is analysed.', 'படம் படிக்கப்பட்ட பிறகு எழுத்துகள் இங்கே வரும்.')}</p>
        )}
        {words.length > 0 && lines.length === 0 && (
          <p className="muted small">{t('No characters match.', 'பொருந்தும் எழுத்து எதுவும் இல்லை.')}</p>
        )}

        {lines.map(([ln, lineWords]) => (
          <div key={ln}>
            <div className="glyph-line">{t('Line', 'வரி')} {ln}</div>
            <div className="glyph-grid">
              {lineWords.map(word => {
                const pct = Math.round((word.confidence || 0) * 100)
                const state = isEdited(word) ? 'is-edited' : isLow(word) ? 'is-low' : ''
                return (
                  <button
                    key={word.id}
                    className={`glyph-cell ${state} ${word.id === hoveredWordId ? 'is-active' : ''}`}
                    title={`#${word.id}`}
                    onMouseEnter={() => onWordHover?.(word.id)}
                    onMouseLeave={() => onWordHover?.(null)}
                    onFocus={() => onWordHover?.(word.id)}
                    onClick={(e) => onWordClick?.(word.id, e.clientX, e.clientY)}
                  >
                    <span className="glyph tamil">{corrections[word.id] ?? word.modern_tamil ?? '?'}</span>
                    <span className="meta">{isEdited(word) ? t('edited', 'திருத்தம்') : `${pct}%`}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
