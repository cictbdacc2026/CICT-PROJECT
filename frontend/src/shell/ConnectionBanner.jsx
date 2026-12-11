import { useEffect, useRef, useState } from 'react'
import { BACKEND_URL, SERVER_DOWN, SERVER_UP } from '../auth'
import { initialLang } from '../i18n'
import './shell.css'

// A small note at the top of the screen when the connection is the problem:
// the device is offline, or the reading service does not answer at all. It
// checks again on its own and goes when things are back, so a visitor knows
// it is not their photo or their password at fault.

const TEXT = {
  offline: ['You are offline. Readings need the internet; what is on screen stays.', 'இணைய இணைப்பு இல்லை. படிக்க இணையம் தேவை; திரையில் உள்ளவை அப்படியே இருக்கும்.'],
  down: ['The reading service is not answering. Trying again…', 'வாசிப்புச் சேவை பதிலளிக்கவில்லை. மீண்டும் முயல்கிறது…'],
  back: ['Connected again.', 'மீண்டும் இணைந்தது.'],
  close: ['Dismiss', 'மூடு'],
}

export default function ConnectionBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  const [down, setDown] = useState(false)
  const [back, setBack] = useState(false)
  const [hidden, setHidden] = useState(false)
  const wait = useRef(10000)
  const downRef = useRef(false)
  const timers = useRef({})

  useEffect(() => {
    const t = timers.current
    const showBack = () => { setBack(true); clearTimeout(t.back); t.back = setTimeout(() => setBack(false), 3500) }
    const onOffline = () => { setOffline(true); setHidden(false) }
    const onOnline = () => { setOffline(false); showBack() }
    const onDown = () => { if (!downRef.current) { downRef.current = true; setDown(true); setHidden(false) } }
    const onUp = () => { wait.current = 10000; if (downRef.current) { downRef.current = false; setDown(false); showBack() } }
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    window.addEventListener(SERVER_DOWN, onDown)
    window.addEventListener(SERVER_UP, onUp)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      window.removeEventListener(SERVER_DOWN, onDown)
      window.removeEventListener(SERVER_UP, onUp)
      clearTimeout(t.back); clearTimeout(t.poll)
    }
  }, [])

  // while the service is down (and the device online), ask it now and then, waiting longer each time
  useEffect(() => {
    if (!down || offline) return undefined
    const t = timers.current
    const check = () => {
      fetch(`${BACKEND_URL}/health`, { cache: 'no-store' })
        .then(r => { if (!r.ok) throw new Error() })
        .catch(() => {
          wait.current = Math.min(wait.current * 1.6, 60000)
          t.poll = setTimeout(check, wait.current)
        })
    }
    t.poll = setTimeout(check, wait.current)
    return () => clearTimeout(t.poll)
  }, [down, offline])

  const lang = initialLang() === 'ta' ? 1 : 0
  const kind = offline ? 'offline' : down ? 'down' : back ? 'back' : null
  return (
    <div className="shell-banner-zone" role="status" aria-live="polite">
      {kind && !(hidden && kind !== 'back') && (
        <div className={`shell-banner is-${kind}`}>
          <span className="shell-banner-dot" aria-hidden="true" />
          <span>{TEXT[kind][lang]}</span>
          {kind !== 'back' && (
            <button type="button" className="shell-banner-x" onClick={() => setHidden(true)} aria-label={TEXT.close[lang]}>
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" /></svg>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
