import { useEffect, useRef } from 'react'

// The phone's Back button (and the browser's). A screen that opens over
// another (signing in, a photo being read) adds a step to the history, so Back
// closes that screen instead of leaving the site. If Back only moves within the
// screen (a reading under way is stopped, the photo stays), the step is put
// back for the next press. A screen closed by its own button takes its step
// away again, a moment later: a screen that opens in that moment (or the same
// one, set up twice by React in development) takes the step over instead.

const stack = []
let skip = 0    // history steps this file took away itself: their Back is not the visitor's
let spare = 0   // steps whose screen has closed, not yet taken away
let listening = false

function onPop() {
  if (skip > 0) { skip--; return }
  const step = stack[stack.length - 1]
  if (!step) return
  step.popped = true
  step.run()
  setTimeout(() => {
    if (stack.includes(step) && step.popped) {
      step.popped = false
      history.pushState({ simpleStep: stack.length }, '')
    }
  }, 0)
}

function takeAwaySpares() {
  while (spare > 0) { spare--; skip++; history.back() }
}

export function useBackStep(active, onBack) {
  const handler = useRef(onBack)
  handler.current = onBack
  useEffect(() => {
    if (!active) return undefined
    if (!listening) { window.addEventListener('popstate', onPop); listening = true }
    const step = { run: () => handler.current(), popped: false }
    stack.push(step)
    if (spare > 0) spare--
    else history.pushState({ simpleStep: stack.length }, '')
    return () => {
      stack.splice(stack.indexOf(step), 1)
      if (!step.popped) { spare++; setTimeout(takeAwaySpares, 0) }
    }
  }, [active])
}
