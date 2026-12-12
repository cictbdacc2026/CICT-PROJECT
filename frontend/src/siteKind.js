import { useEffect, useState } from 'react'
import { wants3D } from './scene'

// Which of the two sites a visitor gets:
//  · the temple site (App.jsx): the 3D walk, on every device, phones included,
//    and the administrators' tools. Where the walk cannot be drawn well on a
//    computer or a tablet it carries on over its painted sky (scene.js).
//  · the phone site (mobile/MobileApp.jsx): the reading workstation alone, no
//    3D. Kept as the phones' backup. It opens on a phone that cannot draw the
//    walk well (no WebGL, little memory, graphics drawn without a graphics
//    chip, or the scene lost its graphics memory earlier in the visit), and
//    on every phone and phone-sized window when the site's developer switches
//    phones over to it.
//
// The developer's switch, for everyone: PHONE_SITE in the server's .env
// ("3d", the default, or "simple"). Caddy writes it into the page as it
// serves it (deploy/Caddyfile), so changing it needs `docker compose up -d`,
// no rebuild. Anywhere it is not written in (npm run dev) it counts as "3d".
// The switch for one browser, to look at either site: ?site=simple or
// ?site=3d in the address (kept in that browser), ?site=auto to follow the
// server again.
// index.html repeats these tests for its early downloads.

// a window of phone width (a phone on its side is known as a phone, below; a
// computer's window is not made a phone by being short, as with its developer
// tools open under the page)
export const PHONE_SIZE = '(max-width: 640px)'

const CHOICE = 'cict_site' // this browser's own choice: 'simple' or '3d'

const ua = () => (typeof navigator !== 'undefined' && navigator.userAgent) || ''

/** A phone, by what the browser says it is (tablets are not phones). Phones
 *  name themselves "Mobile" (an iPad's Safari does too, so it is ruled out). */
export function isPhone() {
  const s = ua()
  return /iPhone|iPod|Windows Phone|IEMobile|Opera Mini|BlackBerry/i.test(s) || (/Mobile/i.test(s) && !/iPad|Tablet/i.test(s))
}

/** A hand-held device with a camera to hand: a phone or a tablet. */
export function isPhoneOrTablet() {
  if (typeof navigator === 'undefined') return false
  const s = ua()
  const media = q => !!window.matchMedia?.(q).matches
  if (isPhone()) return true
  if (/Android|iPad|Silk|Kindle/i.test(s)) return true
  // iPadOS reports itself as a Mac, but a Mac has no touch screen
  if (/Macintosh/.test(s) && navigator.maxTouchPoints > 1) return true
  // a touch screen with no mouse or trackpad at all
  return media('(pointer: coarse)') && !media('(any-pointer: fine)')
}

const phoneSized = () => !!window.matchMedia?.(PHONE_SIZE).matches

// ?site=… in the address: kept for this browser, then taken out of the address
// (it should not travel on in a shared link)
;(() => {
  try {
    const url = new URL(window.location.href)
    const asked = url.searchParams.get('site')
    if (asked === null) return
    if (asked === 'simple' || asked === '3d') localStorage.setItem(CHOICE, asked)
    else if (asked === 'auto') localStorage.removeItem(CHOICE)
    url.searchParams.delete('site')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  } catch { /* no storage: the server's setting stands */ }
})()

/** What phones get: '3d' or 'simple' (this browser's own choice first, then the server's). */
export function phoneSiteSetting() {
  try {
    const own = localStorage.getItem(CHOICE)
    if (own === 'simple' || own === '3d') return own
  } catch { /* private mode */ }
  const server = (document.querySelector('meta[name="cict-phone-site"]')?.content || '').trim().toLowerCase()
  return server === 'simple' ? 'simple' : '3d'
}

function phoneSiteNow() {
  if (phoneSiteSetting() === 'simple') return isPhone() || phoneSized()
  // the 3D site for phones, unless this phone cannot draw it well
  return isPhone() && !wants3D()
}

/**
 * Whether the phone site is wanted now. Switched to the phone site for
 * everyone, a computer or tablet follows its window: made phone-sized it
 * becomes the phone site, and widened again the temple site (once the
 * resizing has stopped).
 */
export function usePhoneSite() {
  const [phone, setPhone] = useState(phoneSiteNow)
  useEffect(() => {
    if (isPhone() || phoneSiteSetting() !== 'simple') return // a phone keeps its site, whichever way it is held
    const mq = window.matchMedia?.(PHONE_SIZE)
    if (!mq) return
    let timer = 0
    const on = () => { clearTimeout(timer); timer = setTimeout(() => setPhone(mq.matches), 350) }
    mq.addEventListener('change', on)
    return () => { clearTimeout(timer); mq.removeEventListener('change', on) }
  }, [])
  return phone
}
