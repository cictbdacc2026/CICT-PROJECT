import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { SITE } from '../site'
import LangSwitch from './LangSwitch'

// the account panel comes in a file of its own, fetched when it is first opened
const AccountDialog = lazy(() => import('../account/AccountDialog'))

// On the home page the header is only the institution's name, laid over the
// 3D sky; it compacts as the journey scrolls (driven by --tj-r) and turns
// solid once the journey has scrolled away. The reading chamber gets a dark,
// lamplit bar; the administrators' tools a stone bar with their navigation.
function useJourneyPassed(active) {
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    if (!active) return
    // the 3D walk: once it has scrolled away; the lighter page: as soon as
    // its content starts to pass under the bar
    const check = () => {
      const tj = document.querySelector('.tj')
      setPassed(tj ? tj.getBoundingClientRect().bottom < 72 : window.scrollY > 16)
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => { window.removeEventListener('scroll', check); window.removeEventListener('resize', check) }
  }, [active])
  return passed
}

function Account({ session, onSignOut }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  if (!session?.user) return null
  const out = t('Sign out', 'வெளியேறு')
  const name = session.user.name || ''
  // The name opens the account panel (password, data, deleting the account).
  // Below a wide screen the name gives way to its initial; on the narrowest
  // phones Sign out becomes an exit mark. Both keep their labels.
  return (
    <div className="account">
      <button type="button" className="account-me" aria-haspopup="dialog" aria-expanded={open}
        aria-label={t(`Your account: ${name}`, `உங்கள் கணக்கு: ${name}`)} title={session.user.email} onClick={() => setOpen(true)}
        onPointerEnter={() => import('../account/AccountDialog')}>
        <span className="account-avatar" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
        <span className="account-name" aria-hidden="true">{name}</span>
      </button>
      {open && <Suspense fallback={null}><AccountDialog onClose={() => setOpen(false)} /></Suspense>}
      <button type="button" className="account-out" onClick={onSignOut} aria-label={out} title={out}>
        <svg className="account-out-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="M8 3.5H4.5v13H8M12.5 6.5 16 10l-3.5 3.5M16 10H7.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="account-out-text">{out}</span>
      </button>
    </div>
  )
}

// The header's height, kept on <html> as --site-header-h, so what sits under
// it (the workspace, the plaque's text) clears it at every width and language.
function useHeaderHeight(ref) {
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--site-header-h', `${el.offsetHeight}px`)
      window.dispatchEvent(new Event('site-header-resize'))
    })
    ro.observe(el)
    return () => ro.disconnect()
  })
}

export default function Navbar({ activePage, setActivePage, session, onSignOut }) {
  const { t } = useLang()
  const home = activePage === 'landing'
  const passed = useJourneyPassed(home)
  const header = useRef(null)
  useHeaderHeight(header)
  // on a phone the pages scroll sideways under the name: bring the current one into view
  useEffect(() => {
    const nav = header.current?.querySelector('.site-nav')
    const cur = nav?.querySelector('[aria-current="page"]')
    if (!nav || !cur || nav.scrollWidth <= nav.clientWidth) return
    const left = cur.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft
    nav.scrollTo({ left: left - (nav.clientWidth - cur.offsetWidth) / 2 })
  }, [activePage])
  // The institution's emblem beside its name. On a narrow phone the name
  // gives way to the short form (the full name stays the link's label).
  const brand = (progress = null) => (
    <>
      <img className="brand-mark" src={`${import.meta.env.BASE_URL}images/cict-emblem.webp`} alt="" width="96" height="96" decoding="async" />
      <span className="brand-text">
        <span className="brand-en" lang="en">
          <span className="brand-full">{SITE.institution.en}</span>
          <span className="brand-short" aria-hidden="true">{SITE.short}</span>
        </span>
        <span className="brand-ta" lang="ta">{SITE.institution.ta}</span>
        {progress}
      </span>
    </>
  )
  // In the 3D temple the header moves the camera (to the sky or to the stone);
  // in the lighter page the workspace is the plain reading page.
  const goTemple = where => {
    if (document.querySelector('.tj')) window.dispatchEvent(new CustomEvent('tj:go', { detail: where }))
    else if (where === 'workspace') setActivePage('chamber')
    else window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const skip = <a className="skip-link" href="#main">{t('Skip to main content', 'முக்கியப் பகுதிக்குச் செல்லுங்கள்')}</a>

  if (home) {
    return (
      <header ref={header} className={`site-header site-header--overlay${passed ? ' is-solid' : ''}${session ? ' has-account' : ''}`}>
        {skip}
        <div className="site-header-inner">
          <a className="brand" href="#main" onClick={e => { e.preventDefault(); goTemple('sky') }}>
            {brand(<span className="brand-progress" aria-hidden="true" />)}
          </a>
          <div className="site-header-end">
            {session && (
              <nav className="site-nav" aria-label={t('Main', 'முதன்மை')}>
                <button onClick={() => goTemple('workspace')}>{t('Workspace', 'பணியிடம்')}</button>
              </nav>
            )}
            <LangSwitch />
            <Account session={session} onSignOut={onSignOut} />
          </div>
        </div>
      </header>
    )
  }

  if (activePage === 'chamber') {
    return (
      <header className="site-header site-header--chamber">
        {skip}
        <div className="site-header-inner">
          <a className="brand" href="#main" onClick={e => { e.preventDefault(); setActivePage('landing') }}>{brand()}</a>
          <div className="site-header-end">
            <nav className="site-nav" aria-label={t('Main', 'முதன்மை')}>
              <button onClick={() => setActivePage('landing')}>{t('Home', 'முகப்பு')}</button>
              <button aria-current="page">{t('Workspace', 'பணியிடம்')}</button>
            </nav>
            <LangSwitch />
            <Account session={session} onSignOut={onSignOut} />
          </div>
        </div>
      </header>
    )
  }

  const links = [
    ['translator', t('Workstation', 'பணியிடம்')],
    ['memory', t('Correction memory', 'சேமித்த திருத்தங்கள்')],
    ['dataset', t('Training data', 'பயிற்சித் தரவு')],
    ['users', t('Access', 'அணுகல்')],
    ['reports', t('Reports', 'புகார்கள்')],
    ['system', t('System', 'அமைப்பு')],
  ]
  // the administrators' bar: the pale stone the reader sees at the wall
  return (
    <header ref={header} className="site-header site-header--admin">
      {skip}
      <div className="site-header-inner">
        <a className="brand" href="#main" onClick={e => { e.preventDefault(); setActivePage('translator') }}>{brand()}</a>
        <div className="site-header-end">
          <nav className="site-nav" aria-label={t('Administration', 'நிர்வாகம்')}>
            {links.map(([key, label]) => (
              <button key={key} aria-current={activePage === key ? 'page' : undefined} onClick={() => setActivePage(key)}>{label}</button>
            ))}
          </nav>
          <LangSwitch />
          <Account session={session} onSignOut={onSignOut} />
        </div>
      </div>
    </header>
  )
}
