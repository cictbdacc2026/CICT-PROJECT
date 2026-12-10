import { useLang } from '../i18n'

// English | தமிழ் — one switch for the whole site; every copy of it shows the
// same choice. `tone` picks the look for where it sits (header, stone).
export default function LangSwitch({ tone = 'header', className = '' }) {
  const { lang, setLang } = useLang()
  return (
    <div className={`lang-switch lang-switch--${tone} ${className}`} role="group" aria-label="Language · மொழி">
      <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
      <button type="button" lang="ta" aria-pressed={lang === 'ta'} onClick={() => setLang('ta')}>தமிழ்</button>
    </div>
  )
}
