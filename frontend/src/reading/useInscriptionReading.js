import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { BACKEND_URL, changeReading, getSession, readingJob, startReadingJob, stopReadingJob } from '../auth'
import { useLang } from '../i18n'
import { serverText } from '../serverText'
import { shrinkPhoto } from './shrinkPhoto'

// One photograph in, the reading out. Choosing a photograph only sets it in the
// workspace and finds its lines; nothing is read until the visitor has chosen
// what to read (the whole photograph, some of its lines, or regions they draw)
// and pressed Start.
//
// Start sends the photograph once, as a reading job (backend/jobs.py): the
// server finds the letters, reads them, has them set in today's Tamil and in
// English, and saves the result to the visitor's account, whether or not the
// page is still open. The page asks how far it has got, and shows each step as
// the server reaches it. The job's number is kept on this device, so a reload
// picks the reading up again where it is.

const NO_LINES = { status: 'idle', list: [], width: 0, height: 0 }
const JOB_KEY = 'tirs-reading-job'
const PHOTO_KEY = 'tirs-keep-photo'
const KEPT_FOR = 2 * 60 * 60 * 1000 // as long as the server answers for a finished job
const STEP = { queued: 0, finding: 0, reading: 1, translating: 2 }

function stored() {
  try {
    const j = JSON.parse(localStorage.getItem(JOB_KEY) || 'null')
    return j && j.id && j.user === getSession()?.user?.id && Date.now() - j.at < KEPT_FOR ? j : null
  } catch {
    return null
  }
}
const store = job => { try { localStorage.setItem(JOB_KEY, JSON.stringify(job)) } catch { /* private mode */ } }
const unstore = id => { try { if (!id || stored()?.id === id) localStorage.removeItem(JOB_KEY) } catch { /* private mode */ } }

const text = v => (typeof v === 'string' ? v.trim() : '')

// what the translation says, as the page shows it
function meaningOf(data) {
  return {
    carved: text(data.ai_refined_sentence),
    modern: text(data.modern_tamil_sentence),
    // what it says, side by side: in everyday Tamil and in plain English
    // (whole sentences, backend/meaning.py), whatever the site's language
    meaningTa: text(data.tamil_meaning),
    meaningEn: text(data.plain_english) || text(data.english_translation),
    english: text(data.english_translation), // the faithful translation, line by line
    // a note on the inscription, in both languages
    noteTa: text(data.ai_meaning),
    noteEn: text(data.english_meaning),
    lineBreakdown: data.line_breakdown || [],
  }
}

// a finished job, as the page shows it
function fromJob(job) {
  const r = job.result || {}
  const base = {
    raw: r.raw || '', lines: r.lines || [], alternatives: r.alternatives || [],
    name: job.filename, choice: job.choice, labels: job.labels,
    readingId: job.reading_id, hasPhoto: !!job.has_photo, at: Date.now(),
  }
  if (!r.refined) return { ...base, failed: true, failReason: r.refine_error?.status === 429 ? 'limit' : null }
  return { ...base, ...meaningOf(r.refined) }
}

export function useInscriptionReading() {
  const { t } = useLang()
  const [file, setFile] = useState(null)
  const [url, setUrl] = useState(null)
  const [stage, setStage] = useState('empty') // empty | ready | reading | translating | done | error
  const [step, setStep] = useState(0)
  const [ahead, setAhead] = useState(0)       // readings waiting before this one
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [lines, setLines] = useState(NO_LINES) // the photograph's lines, from the service
  const [resumed, setResumed] = useState(null) // a reading picked up after a reload: { name, choice, labels }
  const [keepPhoto, setKeepPhotoRaw] = useState(() => { try { return localStorage.getItem(PHOTO_KEY) === '1' } catch { return false } })
  const runId = useRef(0)
  const fileId = useRef(0)
  const jobId = useRef(null)
  const timer = useRef(0)

  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  useEffect(() => () => clearTimeout(timer.current), [])

  const setKeepPhoto = on => {
    setKeepPhotoRaw(on)
    try { localStorage.setItem(PHOTO_KEY, on ? '1' : '0') } catch { /* private mode */ }
  }

  const messageFor = (status, code, detail) => (
    status === 401
      ? t('Your session has ended. Sign in again to continue.', 'நீங்கள் வெளியேற்றப்பட்டீர்கள். தொடர மீண்டும் உள்நுழையுங்கள்.')
      : status === 429
        ? t('You have read the most inscriptions allowed for one day. You can read more tomorrow; your readings so far are kept in your account.',
          'ஒரு நாளில் படிக்கக்கூடிய அதிகபட்ச கல்வெட்டுகளைப் படித்துவிட்டீர்கள். நாளை மீண்டும் படிக்கலாம்; இதுவரை படித்தவை உங்கள் கணக்கில் உள்ளன.')
      : status === 413
        ? t('This photo is too large to send. Choose a smaller one, or take the photo again at a lower resolution.',
          'இந்தப் படம் அனுப்ப முடியாத அளவுக்குப் பெரியது. சிறிய படத்தைத் தேர்வு செய்யுங்கள், அல்லது குறைந்த தெளிவுத்திறனில் மீண்டும் எடுங்கள்.')
      : status === 503
        ? t('Many people are reading inscriptions right now. Please try again in a minute.',
          'இப்போது பலர் கல்வெட்டுகளைப் படிக்கிறார்கள். ஒரு நிமிடம் கழித்து மீண்டும் முயற்சி செய்யுங்கள்.')
      : status === 409 && detail
        ? serverText(detail)
      : status === 400
        ? t('This file could not be opened as a photo. Use a JPEG, PNG or WebP picture.',
          'இந்தக் கோப்பைப் படமாகத் திறக்க முடியவில்லை. JPEG, PNG அல்லது WebP படத்தைப் பயன்படுத்துங்கள்.')
      : code === 'empty'
        ? t('No characters could be found here. Try choosing more of the inscription, or a sharper, straight-on photograph.',
          'இங்கே எழுத்துகள் எதுவும் கிடைக்கவில்லை. கல்வெட்டின் இன்னும் கொஞ்சம் பகுதியைத் தேர்வு செய்யுங்கள், அல்லது நேராகவும் தெளிவாகவும் எடுத்த படத்தைப் பயன்படுத்துங்கள்.')
      : status === 422
        ? t('No characters were found in what you chose. Try choosing more of the inscription.', 'நீங்கள் தேர்வு செய்த பகுதியில் எழுத்துகள் கிடைக்கவில்லை. கல்வெட்டின் இன்னும் கொஞ்சம் பகுதியைத் தேர்வு செய்யுங்கள்.')
      : status === 0
        ? t('The reading service cannot be reached. Please try again in a moment.', 'சர்வருடன் இணைக்க முடியவில்லை. சிறிது நேரம் கழித்து மீண்டும் முயற்சி செய்யுங்கள்.')
        : t('The inscription could not be read. Please try another photo.', 'கல்வெட்டைப் படிக்க முடியவில்லை. வேறு ஒரு படத்தை முயற்சி செய்யுங்கள்.')
  )

  function fail(message) {
    setError(message)
    setStage('error')
  }

  // ask the server how far the reading has got, until it has finished
  // (first: its answer when the reading was started, shown at once)
  function follow(id, run, first = null) {
    const began = Date.now()
    let misses = 0
    const again = ms => { clearTimeout(timer.current); timer.current = setTimeout(tick, ms) }
    function show(job) {
      if (job.stage in STEP) {
        setStage(job.stage === 'translating' ? 'translating' : 'reading')
        setStep(STEP[job.stage])
        setAhead(job.stage === 'queued' ? job.ahead || 0 : 0)
        again(document.hidden ? 5000 : Date.now() - began < 20000 ? 800 : 1500)
        return
      }
      unstore(id)
      jobId.current = null
      if (job.stage === 'done') {
        setResult(fromJob(job))
        setStage('done')
      } else if (job.stage === 'error') {
        fail(messageFor(job.error?.status, job.error?.code, job.error?.detail))
      } else {
        setStage(s => (s === 'reading' || s === 'translating' ? (file ? 'ready' : 'empty') : s))
      }
    }
    async function tick() {
      if (run !== runId.current) return
      let job
      try {
        job = await readingJob(id)
      } catch (e) {
        if (run !== runId.current) return
        if (e.status === 404) {
          // the server no longer knows it: restarted while reading, or finished long ago
          unstore(id)
          jobId.current = null
          fail(t('This reading was interrupted, so it was not finished. Please read the photo again. Anything already finished is in your readings.',
            'இந்த வாசிப்பு இடையில் நின்றுவிட்டதால் முடியவில்லை. படத்தை மீண்டும் படியுங்கள். ஏற்கெனவே முடிந்தவை உங்கள் முடிவுகளில் உள்ளன.'))
          return
        }
        if (e.status === 401) { fail(messageFor(401)); return }
        misses++ // no answer: keep asking, less and less often (the connection banner says why)
        again(Math.min(15000, 1000 * 2 ** misses))
        return
      }
      if (run !== runId.current) return
      misses = 0
      show(job)
    }
    if (first) show(first)
    else tick()
  }

  // a reading under way when the page was last open: carry on following it
  useEffect(() => {
    const job = stored()
    if (!job) return
    const run = ++runId.current
    jobId.current = job.id
    setResumed({ name: job.name, choice: job.choice, labels: job.labels })
    setStep(0)
    setStage('reading')
    follow(job.id, run)
    return () => { runId.current++; clearTimeout(timer.current) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function findLines(f, id) {
    setLines({ ...NO_LINES, status: 'loading' })
    try {
      const form = new FormData()
      form.append('file', f)
      const { data } = await axios.post(`${BACKEND_URL}/detect-lines`, form, { timeout: 120000 })
      if (id !== fileId.current) return
      setLines({ status: 'done', list: data.lines || [], width: data.width, height: data.height })
    } catch {
      if (id !== fileId.current) return
      setLines({ ...NO_LINES, status: 'error' })
    }
  }

  /**
   * Reads the photograph. `choice` is what to read:
   *   { kind: 'whole' } | { kind: 'lines', lines: [line, …] } | { kind: 'regions', regions: [{x, y, w, h}, …] }
   */
  async function start(choice = { kind: 'whole' }) {
    if (!file) return
    const run = ++runId.current
    clearTimeout(timer.current)
    setStep(0) // in the same render as the stage: a second reading must not start at the last one's step
    setAhead(0)
    setStage('reading')
    setError(null)
    setResult(null)
    setResumed(null)
    const labels = choice.kind === 'lines' ? choice.lines.map(l => l.id) : null
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('choice', choice.kind)
      form.append('keep_photo', keepPhoto ? 'true' : 'false')
      if (choice.kind === 'lines' && choice.lines?.length) {
        // with each line its letters as found in the whole photo, so that a
        // letter whose strokes run past the line is read whole
        form.append('selection_json', JSON.stringify({ lines: choice.lines.map(({ a, b, x0, x1, up, down, boxes }) => ({ a, b, x0, x1, up, down, boxes })) }))
        // the number each line has on the photograph
        form.append('labels_json', JSON.stringify(labels))
      } else if (choice.kind === 'regions' && choice.regions?.length) {
        form.append('selection_json', JSON.stringify({ regions: choice.regions }))
      }
      const job = await startReadingJob(form)
      if (run !== runId.current) { stopReadingJob(job.id); return }
      jobId.current = job.id
      store({ id: job.id, user: getSession()?.user?.id, name: file.name, choice: choice.kind, labels, at: Date.now() })
      follow(job.id, run, job)
    } catch (err) {
      if (run !== runId.current) return
      fail(messageFor(err?.response ? err.response.status : 0, null, err?.response?.data?.detail))
    }
  }

  // stop the reading under way (nothing more is done or saved for it)
  function stop() {
    const id = jobId.current
    jobId.current = null
    clearTimeout(timer.current)
    if (id) { stopReadingJob(id); unstore(id) }
  }

  // a new photograph: set it in the workspace and find its lines; read nothing
  // yet. A large one is first made smaller on the device (shrinkPhoto.js).
  async function choose(picked) {
    if (!picked || !picked.type?.startsWith('image/')) return
    runId.current++
    const id = ++fileId.current
    const f = await shrinkPhoto(picked)
    if (id !== fileId.current) return // another photograph, or the workspace cleared, meanwhile
    setFile(f)
    setUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(f) })
    setResult(null)
    setError(null)
    setResumed(null)
    setStage('ready')
    findLines(f, id)
  }

  // back to choosing what to read, keeping the photograph
  function edit() {
    if (stage === 'reading' || stage === 'translating') stop()
    runId.current++
    setError(null)
    setResumed(null)
    setStage(file ? 'ready' : 'empty')
  }

  function clear() {
    if (stage === 'reading' || stage === 'translating') stop()
    runId.current++
    fileId.current++
    setFile(null)
    setUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null })
    setResult(null)
    setError(null)
    setResumed(null)
    setLines(NO_LINES)
    setStage('empty')
  }

  // the translation again, when it failed the first time; the saved reading takes it
  async function retryTranslation() {
    if (!result) return
    const run = runId.current
    const before = result
    setStage('translating')
    setStep(2)
    let data = null
    let failReason = null // 'limit': today's translations are used up (no point trying again today)
    try {
      const res = await fetch(`${BACKEND_URL}/refine-ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw_characters: before.raw.split(' '), alternative_sentences: before.alternatives, line_groups: before.lines }),
      })
      if (res.ok) data = await res.json()
      else if (res.status === 429) failReason = 'limit'
    } catch { /* handled below */ }
    if (run !== runId.current) return
    if (!data) {
      setResult({ ...before, failed: true, failReason })
      setStage('done')
      return
    }
    const out = { ...before, ...meaningOf(data), failed: false, failReason: null }
    setResult(out)
    setStage('done')
    if (before.readingId) {
      changeReading(before.readingId, { reading: out.carved || out.raw, modern_tamil: out.modern, meaning_ta: out.meaningTa, english: out.meaningEn || out.english }).catch(() => {})
    }
  }

  const busy = stage === 'reading' || stage === 'translating'
  const name = file?.name || resumed?.name || result?.name || ''
  return {
    file, url, name, stage, step, ahead, result, error, busy, lines, resumed, keepPhoto, setKeepPhoto,
    choose, start, edit, clear, retryTranslation,
  }
}
