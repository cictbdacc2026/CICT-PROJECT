import { useState } from 'react'
import { useLang } from '../i18n'

function CopyButton({ text }) {
  const { t } = useLang()
  const [copied, setCopied] = useState(false)
  if (!text) return null
  return (
    <button
      className="btn btn-sm"
      onClick={() => navigator.clipboard.writeText(text).then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1800)
      })}
    >
      {copied ? t('Copied', 'நகலெடுக்கப்பட்டது') : t('Copy', 'நகலெடு')}
    </button>
  )
}

function Field({ label, copy, children }) {
  return (
    <div>
      <div className="field-head">
        <div className="field-label">{label}</div>
        <CopyButton text={copy} />
      </div>
      {children}
    </div>
  )
}

export default function SentenceOutput({
  fullSentence,
  rawSentence,
  aiRefinedSentence,
  modernTamilSentence,
  englishTranslation,
  tamilMeaning = '', // what it says, in everyday Tamil
  plainEnglish = '', // what it says, in plain English
  aiMeaning,
  englishMeaning,
  aiWordBreakdown = [],
  aiLineBreakdown = [],
  alternativeSentences = [],
  onRefineAI,
  isRefiningAI = false,
}) {
  const { t } = useLang()
  const [tab, setTab] = useState('reading')
  const [show, setShow] = useState('both') // 'both' | 'tamil' | 'english'

  const detectedText = fullSentence || rawSentence
  const translated = aiRefinedSentence || modernTamilSentence
  const showTamil = show !== 'english'
  const showEnglish = show !== 'tamil'
  const variants = alternativeSentences.slice(0, 20)

  const tabs = [
    ['reading', t('Reading and translation', 'முடிவும் மொழிபெயர்ப்பும்')],
    ['lines', t('Line by line', 'வரி வரியாக')],
    ['words', t('Word meanings', 'சொல்லின் பொருள்')],
    ['variants', `${t('Variant readings', 'வேறு வடிவங்கள்')} (${variants.length})`],
  ]

  const notYet = <p className="muted">{t('Generate the translation to see this section.', 'இதைப் பார்க்க முதலில் மொழிபெயர்ப்பை உருவாக்குங்கள்.')}</p>

  return (
    <section className="panel" aria-label={t('Reading', 'முடிவு')}>
      <div className="panel-header">
        <h2>{t('Reading', 'முடிவு')}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="input" value={show} onChange={e => setShow(e.target.value)} aria-label={t('Translation language', 'மொழிபெயர்ப்பு மொழி')}>
            <option value="both">{t('Tamil and English', 'தமிழ், ஆங்கிலம்')}</option>
            <option value="tamil">{t('Tamil only', 'தமிழ் மட்டும்')}</option>
            <option value="english">{t('English only', 'ஆங்கிலம் மட்டும்')}</option>
          </select>
          {onRefineAI && (
            <button className="btn btn-primary" onClick={onRefineAI} disabled={isRefiningAI || !detectedText}>
              {isRefiningAI ? t('Translating…', 'மொழிபெயர்க்கிறது…')
                : translated ? t('Translate again', 'மீண்டும் மொழிபெயர்')
                : t('Generate translation', 'மொழிபெயர்ப்பை உருவாக்கு')}
            </button>
          )}
        </div>
      </div>

      <div className="tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button key={key} role="tab" className="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      <div className="panel-body stack" role="tabpanel">
        {tab === 'reading' && (
          <>
            <Field label={t('Text as read from the inscription', 'கல்வெட்டிலிருந்து படித்த வரிகள்')} copy={detectedText}>
              {detectedText
                ? <p className="reading-text tamil">{detectedText}</p>
                : <p className="muted small">{t('No text yet. Analyse the image first.', 'இன்னும் எதுவும் இல்லை. முதலில் படத்தைப் படியுங்கள்.')}</p>}
            </Field>

            {translated && showTamil && (
              <div className="divided">
                <Field label={t('Modern Tamil', 'இன்றைய தமிழ்')} copy={modernTamilSentence || translated}>
                  <p className="tamil" style={{ fontSize: '1.125rem' }}>{modernTamilSentence || translated}</p>
                </Field>
              </div>
            )}
            {tamilMeaning && showTamil && (
              <div className="divided">
                <Field label={t('Meaning, in everyday Tamil', 'எளிய தமிழில் பொருள்')} copy={tamilMeaning}>
                  <p className="tamil" style={{ fontSize: '1.0625rem' }}>{tamilMeaning}</p>
                </Field>
              </div>
            )}
            {plainEnglish && showEnglish && (
              <div className="divided">
                <Field label={t('Meaning, in plain English', 'எளிய ஆங்கிலத்தில் பொருள்')} copy={plainEnglish}>
                  <p>{plainEnglish}</p>
                </Field>
              </div>
            )}
            {englishTranslation && showEnglish && (
              <div className="divided">
                <Field label={t('English translation', 'ஆங்கில மொழிபெயர்ப்பு')} copy={englishTranslation}>
                  <p>{englishTranslation}</p>
                </Field>
              </div>
            )}
            {aiMeaning && showTamil && (
              <div className="divided">
                <Field label={t('Historical notes (Tamil)', 'வரலாற்றுக் குறிப்புகள் (தமிழ்)')}>
                  <p className="tamil">{aiMeaning}</p>
                </Field>
              </div>
            )}
            {englishMeaning && showEnglish && (
              <div className="divided">
                <Field label={t('Historical notes (English)', 'வரலாற்றுக் குறிப்புகள் (ஆங்கிலம்)')}>
                  <p>{englishMeaning}</p>
                </Field>
              </div>
            )}
            {translated && (
              <p className="alert">{t('Machine-generated draft. Verify before citing.', 'இது மென்பொருள் தந்த வரைவு. மேற்கோள் காட்டும் முன் சரிபார்த்துக்கொள்ளுங்கள்.')}</p>
            )}
          </>
        )}

        {tab === 'lines' && (aiLineBreakdown.length === 0 ? notYet : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{t('Line', 'வரி')}</th>
                  <th scope="col">{t('Inscription text', 'கல்வெட்டில் உள்ளது')}</th>
                  {showTamil && <th scope="col">{t('Modern Tamil', 'இன்றைய தமிழ்')}</th>}
                  {showEnglish && <th scope="col">{t('English', 'ஆங்கிலம்')}</th>}
                </tr>
              </thead>
              <tbody>
                {aiLineBreakdown.map((line, i) => (
                  <tr key={i}>
                    <th scope="row">{line.line_num || i + 1}</th>
                    <td className="tamil">
                      {line.epigraphic_text}
                      {line.word_breakdown?.length > 0 && (
                        <details className="small">
                          <summary>{t('Words', 'சொற்கள்')}</summary>
                          {line.word_breakdown.map((w, j) => (
                            <div key={j}>
                              <strong>{w.word}</strong>
                              {showTamil && w.meaning ? ` — ${w.meaning}` : ''}
                              {showEnglish && w.english_meaning ? ` — ${w.english_meaning}` : ''}
                            </div>
                          ))}
                        </details>
                      )}
                    </td>
                    {showTamil && <td className="tamil">{line.modern_meaning}</td>}
                    {showEnglish && <td>{line.english_translation}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {tab === 'words' && (aiWordBreakdown.length === 0 ? notYet : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{t('Word', 'சொல்')}</th>
                  {showTamil && <th scope="col">{t('Meaning (Tamil)', 'பொருள் (தமிழ்)')}</th>}
                  {showEnglish && <th scope="col">{t('Meaning (English)', 'பொருள் (ஆங்கிலம்)')}</th>}
                </tr>
              </thead>
              <tbody>
                {aiWordBreakdown.map((w, i) => (
                  <tr key={i}>
                    <th scope="row" className="tamil">{w.word}</th>
                    {showTamil && <td className="tamil">{w.meaning}</td>}
                    {showEnglish && <td>{w.english_meaning}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {tab === 'variants' && (variants.length === 0 ? <p className="muted">{t('No variants.', 'வேறு வடிவங்கள் இல்லை.')}</p> : (
          <>
            <p className="alert">
              {t(
                'These are generated automatically from other candidate characters and common word endings. They are suggestions, not attested readings.',
                'இவை மற்ற எழுத்து வாய்ப்புகளையும் வழக்கமான சொல் முடிவுகளையும் வைத்துத் தானாக உருவானவை. இவை பரிந்துரைகள் மட்டுமே; உறுதி செய்யப்பட்டவை அல்ல.'
              )}
            </p>
            <table className="table">
              <tbody>
                {variants.map((text, i) => (
                  <tr key={`${i}-${text}`}>
                    <td style={{ width: '3rem' }}>{i + 1}</td>
                    <td className="tamil" style={{ wordBreak: 'break-word' }}>{text}</td>
                    <td style={{ width: '7rem' }}><CopyButton text={text} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ))}
      </div>
    </section>
  )
}
