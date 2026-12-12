import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { BACKEND_URL, saveReading } from '../auth'
import { useLang } from '../i18n'
import { shrinkPhoto } from './shrinkPhoto'

// One photograph in, the reading out. Choosing a photograph only sets it in the
// workspace and finds its lines; nothing is read until the visitor has chosen
// what to read (the whole photograph, some of its lines, or regions they draw)
// and pressed Start. The recognition service reads it line by line, each line
// in halves, and the lines are rendered in Tamil (as carved, and what it says
// in everyday Tamil) and English. Every finished reading is saved to the
// visitor's account.

function sortWords(list = []) {
  return [...list].sort((a, b) => {
    const la = a.line ?? 1, lb = b.line ?? 1
    if (la !== lb) return la - lb
    return (a.x || 0) - (b.x || 0)
  })
}

const NO_LINES = { status: 'idle', list: [], width: 0, height: 0 }

export function useInscriptionReading() {
  const { t } = useLang()
  const [file, setFile] = useState(null)
  const [url, setUrl] = useState(null)
  const [stage, setStage] = useState('empty') // empty | ready | reading | translating | done | error
  const [step, setStep] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [lines, setLines] = useState(NO_LINES) // the photograph's lines, from the service
  const runId = useRef(0)
  const fileId = useRef(0)

  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  // while the lines are being read, move the lamp along the steps
  useEffect(() => {
    if (stage !== 'reading') return
    setStep(0)
    const id = setTimeout(() => setStep(1), 2400)
    return () => clearTimeout(id)
  }, [stage])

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

  async function translate(id, raw, lineTexts, alternatives, meta) {
    setStage('translating')
    setStep(2)
    let data = null
    let failReason = null // 'limit': today's translations are used up (no point trying again today)
    try {
      const res = await fetch(`${BACKEND_URL}/refine-ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw_characters: raw, alternative_sentences: alternatives, line_groups: lineTexts }),
      })
      if (res.ok) data = await res.json()
      else if (res.status === 429) failReason = 'limit'
    } catch { /* handled below */ }
    if (id !== runId.current) return
    const rawText = raw.join(' ')
    if (!data) {
      setResult({ raw: rawText, lines: lineTexts, alternatives, ...meta, failed: true, failReason })
      setStage('done')
      saveReading({ filename: meta.name, reading: rawText })
      return
    }
    const text = v => (typeof v === 'string' ? v.trim() : '')
    const out = {
      raw: rawText, lines: lineTexts, alternatives, ...meta,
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
    setResult(out)
    setStage('done')
    saveReading({ filename: meta.name, reading: out.carved || rawText, modern_tamil: out.modern, meaning_ta: out.meaningTa, english: out.meaningEn || out.english })
  }

  /**
   * Reads the photograph. `choice` is what to read:
   *   { kind: 'whole' } | { kind: 'lines', lines: [line, …] } | { kind: 'regions', regions: [{x, y, w, h}, …] }
   */
  async function start(choice = { kind: 'whole' }) {
    if (!file) return
    const id = ++runId.current
    setStep(0) // in the same render as the stage: a second reading must not start at the last one's step
    setStage('reading')
    setError(null)
    setResult(null)
    try {
      const form = new FormData()
      form.append('file', file)
      if (choice.kind === 'lines' && choice.lines?.length) {
        // with each line its letters as found in the whole photo, so that a
        // letter whose strokes run past the line is read whole
        form.append('selection_json', JSON.stringify({ lines: choice.lines.map(({ a, b, x0, x1, up, down, boxes }) => ({ a, b, x0, x1, up, down, boxes })) }))
      } else if (choice.kind === 'regions' && choice.regions?.length) {
        form.append('selection_json', JSON.stringify({ regions: choice.regions }))
      }
      const { data } = await axios.post(`${BACKEND_URL}/translate`, form, { timeout: 300000 })
      if (id !== runId.current) return
      const words = sortWords(data.words || [])
      const raw = words.map(w => w.modern_tamil).filter(c => c && c !== '?')
      if (!raw.length) {
        setError(t('No characters could be found here. Try choosing more of the inscription, or a sharper, straight-on photograph.',
          'இங்கே எழுத்துகள் எதுவும் கிடைக்கவில்லை. கல்வெட்டின் இன்னும் கொஞ்சம் பகுதியைத் தேர்வு செய்யுங்கள், அல்லது நேராகவும் தெளிவாகவும் எடுத்த படத்தைப் பயன்படுத்துங்கள்.'))
        setStage('error')
        return
      }
      const byLine = {}
      words.forEach(w => {
        const c = w.modern_tamil
        if (!c || c === '?') return
        ;(byLine[w.line ?? 1] ||= []).push(c)
      })
      const lineTexts = Object.keys(byLine).sort((a, b) => a - b).map(n => ({ line: Number(n), text: byLine[n].join('') }))
      // the number each line has on the photograph (for chosen lines, their own)
      const labels = choice.kind === 'lines' ? choice.lines.map(l => l.id) : null
      await translate(id, raw, lineTexts, data.alternative_sentences || [], { name: file.name, choice: choice.kind, labels })
    } catch (err) {
      if (id !== runId.current) return
      const status = err?.response?.status
      setError(status === 401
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
        : status === 400
          ? t('This file could not be opened as a photo. Use a JPEG, PNG or WebP picture.',
            'இந்தக் கோப்பைப் படமாகத் திறக்க முடியவில்லை. JPEG, PNG அல்லது WebP படத்தைப் பயன்படுத்துங்கள்.')
        : status === 422
          ? t('No characters were found in what you chose. Try choosing more of the inscription.', 'நீங்கள் தேர்வு செய்த பகுதியில் எழுத்துகள் கிடைக்கவில்லை. கல்வெட்டின் இன்னும் கொஞ்சம் பகுதியைத் தேர்வு செய்யுங்கள்.')
          : !err?.response
            ? t('The reading service cannot be reached. Please try again in a moment.', 'சர்வருடன் இணைக்க முடியவில்லை. சிறிது நேரம் கழித்து மீண்டும் முயற்சி செய்யுங்கள்.')
            : t('The inscription could not be read. Please try another photo.', 'கல்வெட்டைப் படிக்க முடியவில்லை. வேறு ஒரு படத்தை முயற்சி செய்யுங்கள்.'))
      setStage('error')
    }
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
    setStage('ready')
    findLines(f, id)
  }

  // back to choosing what to read, keeping the photograph
  function edit() {
    runId.current++
    setError(null)
    setStage(file ? 'ready' : 'empty')
  }

  function clear() {
    runId.current++
    fileId.current++
    setFile(null)
    setUrl(prev => { if (prev) URL.revokeObjectURL(prev); return null })
    setResult(null)
    setError(null)
    setLines(NO_LINES)
    setStage('empty')
  }

  function retryTranslation() {
    if (!result) return
    const { raw, lines: lineTexts, alternatives, name, choice, labels } = result
    translate(runId.current, raw.split(' '), lineTexts, alternatives, { name, choice, labels })
  }

  const busy = stage === 'reading' || stage === 'translating'
  return { file, url, stage, step, result, error, busy, lines, choose, start, edit, clear, retryTranslation }
}
