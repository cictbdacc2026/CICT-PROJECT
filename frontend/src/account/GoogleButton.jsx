import { useEffect, useRef, useState } from 'react'
import { useLang } from '../i18n'
import { getAuthConfig } from '../auth'

// "Continue with Google", for both sites. The button is Google's own (Google
// Identity Services), drawn by Google in a frame of its own, so it always
// looks and reads as Google requires. Google's script is fetched only when
// the server has a Google client ID (GOOGLE_CLIENT_ID in backend/.env) and a
// page shows the button; without one, nothing is shown and nothing is fetched.
// A press gives an ID token, which goes to `onCredential`; the server checks it.

const SCRIPT = 'https://accounts.google.com/gsi/client'

let loading = null
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google)
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.async = true
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google) : reject(new Error('Google sign-in did not start')))
    s.onerror = () => { loading = null; s.remove(); reject(new Error('Google sign-in could not be loaded')) }
    document.head.appendChild(s)
  })
  return loading
}

// One set-up for the page; the button pressed last gets the answer.
let readyFor = null
let answer = null
function setUp(google, clientId) {
  if (readyFor === clientId) return
  google.accounts.id.initialize({
    client_id: clientId,
    callback: r => { if (r?.credential) answer?.(r.credential) },
    ux_mode: 'popup',
    auto_select: false,
    cancel_on_tap_outside: true,
    itp_support: true,
  })
  readyFor = clientId
}

// the server's Google client ID: null where it has none, undefined until known
export function useGoogleClientId() {
  const [id, setId] = useState(undefined)
  useEffect(() => {
    let alive = true
    getAuthConfig().then(c => { if (alive) setId(c?.google_client_id || null) })
    return () => { alive = false }
  }, [])
  return id
}

// text: 'continue_with' | 'signin_with' | 'signup_with'.
// lead, after: shown just before and after the button, and only with it (an "or" line).
// fallback: shown instead where Google sign-in is not on, or cannot load.
export default function GoogleButton({ onCredential, text = 'continue_with', className = 'g-signin', lead = null, after = null, fallback = null }) {
  const { lang } = useLang()
  const clientId = useGoogleClientId()
  const box = useRef(null)
  const mine = useRef(onCredential)
  mine.current = onCredential
  const [state, setState] = useState('loading') // loading | ready | failed

  useEffect(() => {
    if (!clientId) return undefined
    let alive = true
    let observer = null
    const draw = google => {
      const el = box.current
      if (!alive || !el) return
      const width = Math.round(Math.min(400, Math.max(200, el.clientWidth || 320)))
      const drawn = `${width} ${lang} ${text}`
      if (el.dataset.drawn === drawn && el.firstChild) return
      el.dataset.drawn = drawn
      el.replaceChildren()
      google.accounts.id.renderButton(el, {
        type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text, logo_alignment: 'center',
        width, locale: lang === 'ta' ? 'ta' : 'en',
        click_listener: () => { answer = c => mine.current?.(c) },
      })
      setState('ready')
    }
    loadGoogle().then(google => {
      if (!alive) return
      setUp(google, clientId)
      draw(google)
      // the button is drawn at a fixed width: drawn again when its space changes
      if (typeof ResizeObserver !== 'undefined' && box.current) {
        let timer = 0
        observer = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(() => draw(google), 150) })
        observer.observe(box.current)
      }
    }).catch(() => { if (alive) setState('failed') })
    return () => { alive = false; observer?.disconnect() }
  }, [clientId, lang, text])

  if (clientId === undefined) return null
  if (!clientId || state === 'failed') return fallback
  return <>{lead}<div ref={box} className={className} data-state={state} />{after}</>
}
