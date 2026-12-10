import { createContext, useContext } from 'react'

export const LangContext = createContext('en')
// the setter for the site's language (English or Tamil), for the switches
export const SetLangContext = createContext(() => {})

const STORE = 'tirs-lang'
export const initialLang = () => {
  try { return localStorage.getItem(STORE) === 'ta' ? 'ta' : 'en' } catch { return 'en' }
}
export const storeLang = lang => { try { localStorage.setItem(STORE, lang) } catch { /* private mode */ } }

// t('English text', 'தமிழ் உரை') returns the string for the selected language.
export function useLang() {
  const lang = useContext(LangContext)
  const setLang = useContext(SetLangContext)
  return { lang, setLang, t: (en, ta) => (lang === 'ta' ? ta : en) }
}
