import { useEffect, useState } from 'react'

// Which of the two sites a visitor gets:
//  · the phone site (mobile/MobileApp.jsx): the reading workstation alone, no
//    3D, on a phone, or in a window of phone size on any device;
//  · the temple site (App.jsx): the 3D walk, everywhere else (computers and
//    tablets), and the administrators' tools on any device. Where the walk
//    cannot be drawn well it carries on over its painted sky (scene.js).
// index.html repeats these tests for its early downloads.

// a window of phone width (a phone on its side is known as a phone, below; a
// computer's window is not made a phone by being short, as with its developer
// tools open under the page)
export const PHONE_SIZE = '(max-width: 640px)'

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

/**
 * Whether the phone site is wanted now. On a computer or a tablet it follows
 * the window: made phone-sized it becomes the phone site, and widened again
 * the temple site (once the resizing has stopped).
 */
export function usePhoneSite() {
  const [phone, setPhone] = useState(() => isPhone() || phoneSized())
  useEffect(() => {
    if (isPhone()) return // a phone keeps the phone site, whichever way it is held
    const mq = window.matchMedia?.(PHONE_SIZE)
    if (!mq) return
    let timer = 0
    const on = () => { clearTimeout(timer); timer = setTimeout(() => setPhone(mq.matches), 350) }
    mq.addEventListener('change', on)
    return () => { clearTimeout(timer); mq.removeEventListener('change', on) }
  }, [])
  return phone
}
