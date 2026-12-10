import { useCallback, useEffect, useRef, useState } from 'react'
import { LangContext, SetLangContext, initialLang, storeLang, useLang } from '../i18n'
import { getSession, onSessionChange, refreshSession, signOut } from '../auth'
import { useInscriptionReading } from '../reading/useInscriptionReading'
import Welcome from './Welcome'
import ReadTab from './ReadTab'
import ReadingsTab from './ReadingsTab'
import AccountTab from './AccountTab'
import { Icon, TopBar } from './ui'
import './mobile.css'

// The simple site: the reading workstation alone, with no 3D, for phones and
// tablets (and computers without the 3D walk; siteKind.js). Warm paper, ink
// and one terracotta accent; every control in reach of a thumb. Three tabs:
// Read, Your readings, Account.

const TABS = [
  { key: 'read', icon: 'camera', label: ['Read', 'படி'] },
  { key: 'readings', icon: 'list', label: ['Readings', 'முடிவுகள்'] },
  { key: 'account', icon: 'user', label: ['Account', 'கணக்கு'] },
]

function TabBar({ tab, setTab, dot }) {
  const { t } = useLang()
  return (
    <nav className="m-tabbar" aria-label={t('Main', 'முதன்மை')}>
      {TABS.map(x => (
        <button key={x.key} type="button" className="m-tab" aria-current={tab === x.key ? 'page' : undefined} onClick={() => setTab(x.key)}>
          <span className="m-tab-icon"><Icon name={x.icon} />{dot === x.key && <span className="m-tab-dot" aria-hidden="true" />}</span>
          <span className="m-tab-label">{t(...x.label)}</span>
          {dot === x.key && <span className="m-hidden">{t('(new)', '(புதியது)')}</span>}
        </button>
      ))}
    </nav>
  )
}

function Signed({ session }) {
  const reading = useInscriptionReading()
  const [tab, setTabRaw] = useState('read')
  const [dot, setDot] = useState(null)
  const setTab = useCallback(k => {
    setTabRaw(k)
    if (k === 'read') setDot(null)
    window.scrollTo(0, 0)
  }, [])
  // a reading that finishes while another tab is open: a dot on Read
  const was = useRef(reading.stage)
  useEffect(() => {
    if (was.current !== 'done' && reading.stage === 'done' && tab !== 'read') setDot('read')
    was.current = reading.stage
  }, [reading.stage, tab])

  const flow = tab === 'read' && reading.stage !== 'empty'
  return (
    <div className={`m-shell${flow ? ' is-flow' : ''}`}>
      {!flow && <TopBar />}
      <div hidden={tab !== 'read'}><ReadTab reading={reading} visible={tab === 'read'} /></div>
      {tab === 'readings' && <ReadingsTab visible onRead={() => setTab('read')} />}
      {tab === 'account' && <AccountTab session={session} onSignOut={signOut} />}
      {!flow && <TabBar tab={tab} setTab={setTab} dot={dot} />}
    </div>
  )
}

export default function MobileApp() {
  const [lang, setLangRaw] = useState(initialLang)
  const setLang = useCallback(l => { setLangRaw(l); storeLang(l) }, [])
  const [session, setSession] = useState(getSession)
  useEffect(() => onSessionChange(setSession), [])
  useEffect(() => { refreshSession() }, [])
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  // the bars reach under a phone's rounded corners and home indicator, and
  // keep their content clear of them (env(safe-area-inset-*) in mobile.css)
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]')
    if (meta && !meta.content.includes('viewport-fit')) meta.content += ', viewport-fit=cover'
  }, [])

  return (
    <LangContext.Provider value={lang}>
      <SetLangContext.Provider value={setLang}>
        <div className="m-app">
          <a className="m-skip" href="#m-main">{lang === 'ta' ? 'முக்கியப் பகுதிக்குச் செல்லுங்கள்' : 'Skip to main content'}</a>
          {session?.user ? <Signed session={session} /> : <Welcome />}
        </div>
      </SetLangContext.Provider>
    </LangContext.Provider>
  )
}
