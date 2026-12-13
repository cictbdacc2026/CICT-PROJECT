import { useCallback, useEffect, useRef, useState } from 'react'
import { findReadings } from '../auth'

// The reader's saved readings, for both lists (the workspace's and the phone
// site's Readings tab): loaded while `active`, searched on the server as the
// reader types (a moment after they stop), older ones a page at a time, and
// changed in place when one is renamed or deleted.

export function useReadingSearch(active) {
  const [state, setState] = useState({ status: 'idle', list: [], more: false })
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [loadingOlder, setLoadingOlder] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), q.trim() ? 320 : 0)
    return () => clearTimeout(id)
  }, [q])

  const load = useCallback(query => {
    const n = ++seq.current
    setState(s => ({ ...s, status: 'loading' }))
    findReadings({ q: query }).then(
      d => { if (n === seq.current) setState({ status: 'done', list: d.readings, more: d.more }) },
      () => { if (n === seq.current) setState(s => ({ ...s, status: s.list.length ? 'done' : 'error' })) },
    )
  }, [])
  useEffect(() => { if (active) load(query) }, [active, query, load])

  const older = useCallback(() => {
    const last = state.list[state.list.length - 1]
    if (!last || loadingOlder) return
    const n = seq.current
    setLoadingOlder(true)
    findReadings({ q: query, before: last.id })
      .then(d => { if (n === seq.current) setState(s => ({ ...s, list: [...s.list, ...d.readings.filter(r => !s.list.some(x => x.id === r.id))], more: d.more })) })
      .catch(() => {})
      .finally(() => setLoadingOlder(false))
  }, [state.list, query, loadingOlder])

  const remove = useCallback(id => setState(s => ({ ...s, list: s.list.filter(r => r.id !== id) })), [])
  const update = useCallback((id, row) => setState(s => ({ ...s, list: s.list.map(r => (r.id === id ? { ...r, ...row } : r)) })), [])
  const reload = useCallback(() => load(query), [load, query])

  return { ...state, q, setQ, query, older, loadingOlder, remove, update, reload }
}
