import { useEffect, useState } from 'react'

// True once `waiting` has lasted `ms`. The reading service runs on a free
// server that sleeps after a quiet spell, and the first request wakes it,
// which can take most of a minute: past a few seconds, the page says so
// instead of leaving the visitor to wonder whether it is broken.
export function useSlow(waiting, ms = 6000) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!waiting) return
    const id = setTimeout(() => setSlow(true), ms)
    return () => clearTimeout(id)
  }, [waiting, ms])
  return slow
}
