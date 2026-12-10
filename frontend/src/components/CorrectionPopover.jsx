import { useRef } from 'react'
import { useLang } from '../i18n'

/** Small dialog for correcting one character, positioned near the click. */
export default function CorrectionPopover({ word, position, onCorrect, onClose, onForgetMemory, onRemoveBox, onSplitBox }) {
  const { t } = useLang()
  const inputRef = useRef(null)
  if (!word) return null

  const top3 = word.top3 || []
  const options = word.ambiguous_options || []

  const WIDTH = 300
  const HEIGHT = 450
  const isMobile = window.innerWidth <= 480
  const left = isMobile ? '50%' : Math.max(16, Math.min(position.x, window.innerWidth - WIDTH - 16))
  let top = isMobile ? '50%' : position.y
  if (!isMobile && position.y + HEIGHT > window.innerHeight - 20) {
    top = Math.max(16, Math.min(position.y - HEIGHT - 10, window.innerHeight - HEIGHT - 16))
  }

  const choose = (value) => {
    const v = value?.trim()
    if (v) { onCorrect(word.id, v); onClose() }
  }

  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 999, background: isMobile ? 'rgba(0,0,0,0.5)' : 'transparent' }} />

      <div
        className="popover"
        role="dialog"
        aria-label={t('Correct character', 'எழுத்தைத் திருத்து')}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
        style={{ left, top, transform: isMobile ? 'translate(-50%, -50%)' : 'none', width: isMobile ? '90vw' : WIDTH }}
      >
        <div className="panel-header">
          <h3>{t('Character', 'எழுத்து')} #{word.id}</h3>
          <button className="btn btn-sm" onClick={onClose}>{t('Close', 'மூடு')}</button>
        </div>

        <div className="panel-body stack">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="tamil" style={{ fontSize: '2rem', fontWeight: 600 }}>{word.modern_tamil}</span>
            <span className="muted small">{t('Confidence', 'நம்பகத்தன்மை')} {Math.round(word.confidence * 100)}%</span>
          </div>

          {options.length > 1 && (
            <div>
              <div className="field-label">{t('Context options', 'சூழலுக்கு ஏற்ற தேர்வுகள்')}</div>
              <div className="choice-row">
                {options.map((alt, i) => (
                  <button key={i} className="btn choice tamil" aria-pressed={alt === word.modern_tamil} onClick={() => { if (alt !== word.modern_tamil) choose(alt) }}>
                    {alt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {top3.length > 1 && (
            <div>
              <div className="field-label">{t('Other model suggestions', 'மாடல் தரும் பிற பரிந்துரைகள்')}</div>
              <div className="choice-row">
                {top3.map((alt, i) => (
                  <button key={i} className="btn choice" onClick={() => choose(alt.modern_tamil)}>
                    <span className="tamil">{alt.modern_tamil}</span>
                    <span className="muted" style={{ fontSize: '0.6875rem' }}>{Math.round(alt.confidence * 100)}%</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="field-label" htmlFor="cp-input">{t('Type the correct character', 'சரியான எழுத்தை டைப் செய்யுங்கள்')}</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                key={word.id}
                id="cp-input"
                ref={inputRef}
                autoFocus
                className="input tamil"
                maxLength={4}
                defaultValue={word.modern_tamil}
                onKeyDown={(e) => { if (e.key === 'Enter') choose(e.target.value) }}
              />
              <button className="btn btn-primary" onClick={() => choose(inputRef.current?.value)}>{t('Save', 'சேமி')}</button>
            </div>
          </div>

          {(onSplitBox || onRemoveBox) && (
            <div className="divided" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {onSplitBox && (
                <button className="btn btn-sm" onClick={() => { onSplitBox(word.id); onClose() }}>{t('Split box in two', 'கட்டத்தை இரண்டாகப் பிரி')}</button>
              )}
              {onRemoveBox && (
                <button className="btn btn-sm btn-danger" onClick={() => { onRemoveBox(word.id); onClose() }}>{t('Delete box', 'கட்டத்தை நீக்கு')}</button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
