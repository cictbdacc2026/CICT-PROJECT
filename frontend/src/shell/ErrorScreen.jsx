import { Component } from 'react'
import { reportError } from './reportError'
import './shell.css'

// If any part of either site fails while drawing, this takes its place: a
// plain page in both languages with a way back, instead of a blank screen.
// After a new version of the site is published, a tab opened earlier can ask
// for files that are no longer there: that is said plainly, and a reload fixes it.

const isStaleBuild = err => /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Failed to fetch dynamically/i.test(String(err?.message || err))

export function ErrorPage({ stale }) {
  return (
    <main className="shell-page" role="alert">
      <div className="shell-card">
        <img className="shell-mark" src={`${import.meta.env.BASE_URL}images/cict-emblem.webp`} alt="" width="56" height="56" />
        {stale ? (
          <>
            <h1>A new version of the site is ready</h1>
            <p>Reload the page to use it. Your readings are kept in your account.</p>
            <h2 lang="ta">தளத்தின் புதிய பதிப்பு தயாராக உள்ளது</h2>
            <p lang="ta">அதைப் பயன்படுத்தப் பக்கத்தை மீண்டும் ஏற்றுங்கள். உங்கள் வாசிப்புகள் உங்கள் கணக்கில் உள்ளன.</p>
          </>
        ) : (
          <>
            <h1>Something went wrong</h1>
            <p>This page stopped working. Reloading it usually puts it right; your readings are kept in your account.</p>
            <h2 lang="ta">ஏதோ தவறு நேர்ந்தது</h2>
            <p lang="ta">இந்தப் பக்கம் செயல்படுவது நின்றுவிட்டது. மீண்டும் ஏற்றினால் பொதுவாகச் சரியாகிவிடும்; உங்கள் வாசிப்புகள் உங்கள் கணக்கில் உள்ளன.</p>
          </>
        )}
        <div className="shell-actions">
          <button type="button" className="shell-btn shell-btn--primary" onClick={() => window.location.reload()}>Reload · மீண்டும் ஏற்று</button>
          <a className="shell-btn" href={import.meta.env.BASE_URL}>Home · முகப்பு</a>
        </div>
      </div>
    </main>
  )
}

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('The page failed:', error, info?.componentStack)
    // a tab older than the newest version is expected after an update: not an error
    if (!isStaleBuild(error)) reportError('render', error, { componentStack: info?.componentStack })
  }

  render() {
    if (this.state.error) return <ErrorPage stale={isStaleBuild(this.state.error)} />
    return this.props.children
  }
}

// A file of the site that fails to arrive (usually: a new version was
// published since this tab opened) reloads the page once, on its own.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', event => {
    const KEY = 'cict-reloaded-at'
    const last = Number(sessionStorage.getItem(KEY) || 0)
    if (Date.now() - last > 30000) {
      sessionStorage.setItem(KEY, String(Date.now()))
      event.preventDefault()
      window.location.reload()
    }
  })
}
