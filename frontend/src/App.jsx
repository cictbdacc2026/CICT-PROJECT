// The temple site (main.jsx chooses it): the 3D walk, and the administrators' tools.
import './index.css'
import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react'
import axios from 'axios'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import LandingPage from './components/LandingPage'
import ReadingChamber from './pages/ReadingChamber'
import { LangContext, SetLangContext, initialLang, storeLang, useLang } from './i18n'
import { LOW_CONFIDENCE } from './constants'
import './theme/admin-shell.css'

// The administrators' pages and tools come in one file of their own, fetched
// only when an administrator signs in: readers never download them.
const loadAdmin = () => import('./admin/parts')
const adminPart = name => lazy(() => loadAdmin().then(m => ({ default: m[name] })))
const AdminPage = adminPart('AdminPage')
const UploadZone = adminPart('UploadZone')
const InscriptionCanvas = adminPart('InscriptionCanvas')
const OriginalImageViewer = adminPart('OriginalImageViewer')
const RegionSelector = adminPart('RegionSelector')
const TranslationPanel = adminPart('TranslationPanel')
const SentenceOutput = adminPart('SentenceOutput')
const LoadingOverlay = adminPart('LoadingOverlay')
const CorrectionPopover = adminPart('CorrectionPopover')
const MemoryStudio = adminPart('MemoryStudio')
const DatasetStudio = adminPart('DatasetStudio')
const AdminUsers = adminPart('AdminUsers')
const AdminReports = adminPart('AdminReports')
const AdminSystem = adminPart('AdminSystem')

// while the administrators' file arrives (a moment, once per visit)
function AdminLoading() {
  const { t } = useLang()
  return (
    <div className="adm-loading" role="status">
      <span className="adm-loading-mark" aria-hidden="true" />
      {t('Opening the workstation…', 'பணியிடம் திறக்கிறது…')}
    </div>
  )
}
// auth.js also installs the request transport: every backend call carries the token
import { BACKEND_URL, getSession, onSessionChange, refreshSession, signOut } from './auth'

// Pages each role may open. Visitors see only the temple and its sky gate;
// readers walk the temple to the reading chamber; administrators go straight to
// the verification workstation and its tools, without the 3D journey.
const PAGES = {
  guest: ['landing'],
  user: ['landing', 'chamber'],
  admin: ['translator', 'memory', 'dataset', 'users', 'reports', 'system'],
}
const HOME = { guest: 'landing', user: 'landing', admin: 'translator' }
const roleOf = s => s?.user?.role === 'admin' ? 'admin' : s?.user ? 'user' : 'guest'

const LS_KEY = 'tamil_corrections'
function loadCorrections() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') } catch { return {} }
}
function saveCorrections(c) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(c)) } catch { /* noop */ }
}

function Toast({ msg, ok }) {
  return <div className={`toast ${ok ? '' : 'is-error'}`} role="status">{msg}</div>
}

export default function App() {
  const [imageFile, setImageFile]     = useState(null)
  const [imageURL, setImageURL]       = useState(null)
  const [displayImageURL, setDisplayImageURL] = useState(null)
  const [apiResponse, setApiResponse] = useState(null)
  const [isLoading, setIsLoading]     = useState(false)
  const [isRefetching, setIsRefetching] = useState(false)
  const [error, setError]             = useState(null)
  const [hoveredWordId, setHoveredWordId] = useState(null)

  const [threshold, setThreshold]     = useState(0)
  const [corrections, setCorrections] = useState({})
  const [popover, setPopover]         = useState(null)

  const [isRefiningAI, setIsRefiningAI]                             = useState(false)
  const [aiRefinedState, setAiRefinedState]                         = useState(null)
  const [aiModernTamilSentenceState, setAiModernTamilSentenceState] = useState(null)
  const [aiEnglishTranslationState, setAiEnglishTranslationState]   = useState(null)
  const [aiTamilMeaningState, setAiTamilMeaningState]               = useState('')
  const [aiPlainEnglishState, setAiPlainEnglishState]               = useState('')
  const [aiMeaningState, setAiMeaningState]                         = useState(null)
  const [aiEnglishMeaningState, setAiEnglishMeaningState]           = useState(null)
  const [aiWordBreakdownState, setAiWordBreakdownState]             = useState([])
  const [aiLineBreakdownState, setAiLineBreakdownState]             = useState([])

  const [regionMode, setRegionMode]         = useState(false)
  const [selectedRegion, setSelectedRegion] = useState(null)
  const [isAddingBox, setIsAddingBox]       = useState(false)
  const imageNaturalRef                     = useRef({ w: 0, h: 0 })
  const fullInscriptionApiResponseRef       = useRef(null)

  const mergeGap = 0

  const [session, setSession] = useState(getSession)
  const role = roleOf(session)
  const [activePage, setActivePageRaw] = useState(() => HOME[roleOf(getSession())])
  const [chamberFile, setChamberFile] = useState(null)
  const setActivePage = useCallback(page => {
    setActivePageRaw(p => (PAGES[roleOf(getSession())].includes(page) ? page : p))
  }, [])

  useEffect(() => onSessionChange(setSession), [])
  useEffect(() => { refreshSession() }, [])
  // keep the page within what the current role may see
  useEffect(() => {
    setActivePageRaw(p => (PAGES[role].includes(p) ? p : HOME[role]))
    if (role !== 'user') setChamberFile(null)
  }, [role])
  const [toast, setToast]           = useState(null)

  const [zoomLevel, setZoomLevel]         = useState(1.0)   // 0.6x to 2.5x
  const [lang, setLangRaw] = useState(initialLang)
  const setLang = useCallback(l => { setLangRaw(l); storeLang(l) }, [])
  const [service, setService]             = useState(null)  // null while checking
  const t = (en, ta) => (lang === 'ta' ? ta : en)

  useEffect(() => { document.documentElement.lang = lang }, [lang])
  // the administrators' pages stand on the workspace's sandstone (admin.css)
  useEffect(() => {
    document.documentElement.classList.toggle('is-admin', role === 'admin')
    if (role === 'admin') loadAdmin() // their tools start arriving at once
    return () => document.documentElement.classList.remove('is-admin')
  }, [role])

  // a new page starts at its top (not the first: a returning reader's temple
  // page opens at its end, at the workspace: TempleJourney.jsx)
  const firstPage = useRef(true)
  useEffect(() => {
    if (firstPage.current) { firstPage.current = false; return }
    window.scrollTo(0, 0)
  }, [activePage])

  useEffect(() => {
    fetch(`${BACKEND_URL}/health`)
      .then(r => r.json())
      .then(d => setService({ ok: d.status === 'ok' && d.model_loaded !== false, classes: d.classes }))
      .catch(() => setService({ ok: false }))
  }, [])

  function showToast(msg, ok = true) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3500)
  }

  const [isCroppedView, setIsCroppedView] = useState(false)
  const [canvasViewMode, setCanvasViewMode] = useState('both') // 'both' | 'detection' | 'original'

  // ── Derived data ──────────────────────────────────────────────────────────
  const rawWords = apiResponse?.words || []
  const words = useMemo(() => {
    const list = threshold === 0 ? rawWords : rawWords.filter(w => w.confidence >= threshold / 100)
    return sortInscriptionWords(list)
  }, [rawWords, threshold])

  const effectiveFullSentence = useMemo(() => {
    if (!words.length) return apiResponse?.full_sentence || ''
    const sorted = sortInscriptionWords(words)
    return sorted.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
  }, [words, corrections, apiResponse])

  const effectiveAlternatives = useMemo(() => {
    if (!words.length) return apiResponse?.alternative_sentences || []

    const primarySeq = words.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join('')
    if (!primarySeq) return apiResponse?.alternative_sentences || []

    const alts = new Set()

    // 1. Base backend alternative sentences mapped with current corrections
    const baseAlts = apiResponse?.alternative_sentences || []
    baseAlts.forEach(alt => {
      let mod = alt
      Object.entries(corrections).forEach(([id, char]) => {
        const target = words.find(w => String(w.id) === String(id))
        if (target && target.modern_tamil) {
          mod = mod.replaceAll(target.modern_tamil, char)
        }
      })
      if (mod && mod !== primarySeq) alts.add(mod)
    })

    // 2. Candidate substitutions from top3 and ambiguous_options
    words.forEach((word, idx) => {
      const options = (word.top3?.map(t => t.modern_tamil) || word.ambiguous_options || []).filter(c => c && c !== '?')
      options.forEach(cand => {
        const copyWords = [...words]
        copyWords[idx] = { ...word, modern_tamil: cand }
        const varSeq = copyWords.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join('')
        if (varSeq && varSeq !== primarySeq) alts.add(varSeq)
      })
    })

    // 3. Common Tamil Epigraphic / Grammatical Variants
    const grammaticalVariants = ['வு', 'ந்த', 'ந்தது', 'த்தல்', 'த்து', 'ன்', 'கள்', 'அ']
    grammaticalVariants.forEach(suf => {
      alts.add(primarySeq + suf)
    })

    // 4. Euphonic / Sandhi variations for classical Tamil inscriptions
    if (primarySeq.endsWith('ல்')) {
      alts.add(primarySeq.slice(0, -1) + 'ற்')
      alts.add(primarySeq.slice(0, -1) + 'ல')
    }
    if (primarySeq.endsWith('ம்')) {
      alts.add(primarySeq.slice(0, -1) + 'ந்')
      alts.add(primarySeq.slice(0, -1) + 'ங்')
    }

    const result = Array.from(alts).filter(s => s && s.trim().length > 0).slice(0, 10)
    return result.length > 0 ? result : [primarySeq]
  }, [words, corrections, apiResponse])

  const hasResult = !!apiResponse && !isLoading

  function handleFileSelect(file) {
    setImageFile(file)
    const url = URL.createObjectURL(file)
    setImageURL(url)
    setDisplayImageURL(url)
    setApiResponse(null)
    setError(null)
    setHoveredWordId(null)
    setCorrections({})
    setPopover(null)
    setSelectedRegion(null)
    setRegionMode(false)
    setIsCroppedView(false)
    setAiRefinedState(null)
    setAiMeaningState(null)
    setAiEnglishMeaningState(null)
    setAiTamilMeaningState('')
    setAiPlainEnglishState('')
    setAiWordBreakdownState([])

    fullInscriptionApiResponseRef.current = null
    const img = new Image()
    img.onload = () => { imageNaturalRef.current = { w: img.naturalWidth, h: img.naturalHeight } }
    img.src = url
  }

  async function handleTranslate(gapOverride = mergeGap, regionOverride = selectedRegion) {
    if (!imageFile) return
    if (!apiResponse) setIsLoading(true)
    else setIsRefetching(true)
    setError(null)

    try {
      let fileToSend      = imageFile
      let finalDisplayURL = imageURL

      if (regionOverride) {
        const tempImg = new Image()
        await new Promise((resolve, reject) => {
          tempImg.onload = resolve
          tempImg.onerror = () => reject(new Error('Failed to load image for cropping'))
          tempImg.src = imageURL
          if (tempImg.complete) resolve()
        })

        const naturalW = tempImg.naturalWidth  || imageNaturalRef.current.w || 1000
        const naturalH = tempImg.naturalHeight || imageNaturalRef.current.h || 1000

        const cropX = Math.round((regionOverride.x / 100) * naturalW)
        const cropY = Math.round((regionOverride.y / 100) * naturalH)
        const cropW = Math.round((regionOverride.w / 100) * naturalW)
        const cropH = Math.round((regionOverride.h / 100) * naturalH)

        const cropCanvas  = document.createElement('canvas')
        cropCanvas.width  = Math.max(1, cropW)
        cropCanvas.height = Math.max(1, cropH)
        const ctx = cropCanvas.getContext('2d')
        ctx.drawImage(tempImg, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH)

        const blob = await new Promise((res) => cropCanvas.toBlob(res, 'image/jpeg', 0.95))
        fileToSend      = new File([blob], 'cropped_region.jpg', { type: 'image/jpeg' })
        finalDisplayURL = URL.createObjectURL(blob)
      } else {
        finalDisplayURL = imageURL
      }

      const form = new FormData()
      form.append('file', fileToSend)
      form.append('merge_gap', String(gapOverride))

      const data = await axios.post(`${BACKEND_URL}/translate`, form, { timeout: 180000 }).then(r => r.data)
      setApiResponse(data)
      if (!regionOverride) {
        fullInscriptionApiResponseRef.current = data
      }
      setDisplayImageURL(finalDisplayURL)
      setIsCroppedView(!!regionOverride)
      setRegionMode(false)

      // Reset AI refinement state for the new translation
      setAiRefinedState(null)
      setAiMeaningState(null)
      setAiEnglishMeaningState(null)
      setAiTamilMeaningState('')
      setAiPlainEnglishState('')
      setAiWordBreakdownState([])
      setAiLineBreakdownState([])

      showToast(t(`${data.words?.length || 0} characters found`, `${data.words?.length || 0} எழுத்துகள் கிடைத்தன`))
    } catch (err) {
      console.error(err)
      setError(err?.response?.data?.detail || err?.message || 'Server error')
      showToast(t('Analysis failed', 'படிக்க முடியவில்லை'), false)
    } finally {
      setIsLoading(false)
      setIsRefetching(false)
    }
  }

  const handleResetToFullImage = useCallback(() => {
    setSelectedRegion(null)
    setIsCroppedView(false)
    setDisplayImageURL(imageURL)
    setRegionMode(false)
    setHoveredWordId(null)
    setPopover(null)

    const cachedFull = fullInscriptionApiResponseRef.current
    const naturalW = imageNaturalRef.current?.w

    if (cachedFull && cachedFull.words && cachedFull.image_width && (!naturalW || Math.abs(cachedFull.image_width - naturalW) < 10)) {
      setApiResponse(cachedFull)
      showToast(t('Showing the full image', 'முழுப் படம் காட்டப்படுகிறது'))
    } else {
      // Re-trigger full image translation if cached response is missing or belonged to a cropped region
      handleTranslate(mergeGap, null)
    }
  }, [imageURL, mergeGap])

  async function handleRefineAI() {
    if (!words || words.length === 0) return
    setIsRefiningAI(true)
    try {
      const rawChars = words.map(w => corrections[w.id] || w.modern_tamil).filter(c => c && c !== '?')

      const lineMap = {}
      words.forEach(w => {
        const lNum = w.line ?? 1
        if (!lineMap[lNum]) lineMap[lNum] = []
        const char = corrections[w.id] || w.modern_tamil
        if (char && char !== '?') lineMap[lNum].push(char)
      })
      const lineGroups = Object.keys(lineMap).sort((a, b) => Number(a) - Number(b)).map(lNum => ({
        line: Number(lNum),
        text: lineMap[lNum].join('')
      }))

      const res = await fetch(`${BACKEND_URL}/refine-ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raw_characters: rawChars,
          alternative_sentences: effectiveAlternatives,
          line_groups: lineGroups
        })
      })
      if (!res.ok) throw new Error('AI Refinement failed')
      const data = await res.json()
      setAiRefinedState(data.ai_refined_sentence)
      setAiModernTamilSentenceState(data.modern_tamil_sentence || data.ai_refined_sentence)
      setAiEnglishTranslationState(data.english_translation || '')
      setAiTamilMeaningState(typeof data.tamil_meaning === 'string' ? data.tamil_meaning.trim() : '')
      setAiPlainEnglishState(typeof data.plain_english === 'string' ? data.plain_english.trim() : '')
      setAiMeaningState(data.ai_meaning)
      setAiEnglishMeaningState(data.english_meaning || '')
      setAiWordBreakdownState(data.ai_word_breakdown || [])
      setAiLineBreakdownState(data.line_breakdown || [])
      showToast(t('Translation ready', 'மொழிபெயர்ப்பு தயார்'))
    } catch (err) {
      console.error(err)
      showToast(t('Translation service unavailable', 'மொழிபெயர்ப்பு இப்போது கிடைக்கவில்லை'), false)
    } finally {
      setIsRefiningAI(false)
    }
  }

function sortInscriptionWords(wordsList = []) {
  if (!wordsList || !wordsList.length) return []
  return [...wordsList].sort((a, b) => {
    // 1. Line number sort
    const lineA = a.line ?? 1
    const lineB = b.line ?? 1
    if (lineA !== lineB) return lineA - lineB

    // 2. Vertical Y coordinate center position threshold (if lines are equal or unassigned)
    const yA = (a.y || 0) + (a.h || 0) / 2
    const yB = (b.y || 0) + (b.h || 0) / 2
    const avgH = ((a.h || 30) + (b.h || 30)) / 2
    if (Math.abs(yA - yB) > avgH * 0.5) {
      return yA - yB
    }

    // 3. Horizontal X coordinate sort (Left to Right)
    return (a.x || 0) - (b.x || 0)
  })
}

function generateAlternativeSentences(wordList = [], corrMap = {}) {
  if (!wordList || !wordList.length) return []
  const sortedWords = sortInscriptionWords(wordList)
  const primarySeq = sortedWords.map(w => corrMap[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
  if (!primarySeq) return []

  const alts = new Set()
  alts.add(primarySeq)

  // 1. Collect candidate character options per position
  const positionOptions = sortedWords.map(w => {
    const primary = corrMap[w.id] ?? w.modern_tamil
    const topCandidates = (w.top3?.map(t => t.modern_tamil) || w.ambiguous_options || []).filter(c => c && c !== '?')
    const uniqueCands = Array.from(new Set([primary, ...topCandidates]))
    return uniqueCands
  })

  // 2. Multi-position Permutations spread uniformly across beginning, middle, and end of sentence
  const n = sortedWords.length
  
  // Single substitutions for every position index (0 to n-1)
  for (let idx = 0; idx < n; idx++) {
    const opts = positionOptions[idx] || []
    for (const cand of opts) {
      if (alts.size >= 80) break
      const copyWords = [...sortedWords]
      copyWords[idx] = { ...sortedWords[idx], modern_tamil: cand }
      const varSeq = copyWords.map(w => corrMap[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
      if (varSeq) alts.add(varSeq)
    }
  }

  // Dual-position substitutions across varied character distances (beginning + end, middle + end, etc.)
  for (let step = 1; step < n; step += 2) {
    for (let i = 0; i < n - step; i++) {
      const j = i + step
      const optsI = positionOptions[i] || []
      const optsJ = positionOptions[j] || []
      for (const candI of optsI) {
        for (const candJ of optsJ) {
          if (alts.size >= 120) break
          const copyWords = [...sortedWords]
          copyWords[i] = { ...sortedWords[i], modern_tamil: candI }
          copyWords[j] = { ...sortedWords[j], modern_tamil: candJ }
          const permSeq = copyWords.map(w => corrMap[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
          if (permSeq) alts.add(permSeq)
        }
      }
    }
  }

  const result = Array.from(alts).filter(s => s && s.trim().length > 0).slice(0, 20)
  return result.length > 0 ? result : [primarySeq]
}

  const handleCorrect = useCallback((wordId, newChar) => {
    const nextCorrections = { ...corrections, [wordId]: newChar }
    setCorrections(nextCorrections)
    saveCorrections(nextCorrections)

    if (apiResponse?.words) {
      const updatedWords = sortInscriptionWords(apiResponse.words.map(w => w.id === wordId ? { ...w, modern_tamil: newChar } : w))
      const updatedSeq = updatedWords.map(w => w.modern_tamil).filter(c => c && c !== '?').join(' ')
      const updatedAlts = generateAlternativeSentences(updatedWords, nextCorrections)
      setApiResponse(prev => ({
        ...prev,
        words: updatedWords,
        full_sentence: updatedSeq,
        raw_sentence: updatedSeq,
        alternative_sentences: updatedAlts,
      }))

      const word = apiResponse.words.find(w => w.id === wordId)
      if (word) {
        fetch(`${BACKEND_URL}/api/remember`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ word_id: word.id, modern_tamil: newChar })
        }).catch(console.error)
      }
    }
  }, [apiResponse, corrections])

  const handleForgetMemory = useCallback((wordId) => {
    if (!apiResponse?.words) return
    const word = apiResponse.words.find(w => w.id === wordId)
    if (!word) return
    fetch(`${BACKEND_URL}/api/forget-memory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ word_id: word.id })
    })
    .then(r => r.json())
    .then(() => { showToast(t(`Saved correction cleared for #${word.id}`, `#${word.id} திருத்தம் அழிக்கப்பட்டது`)); handleTranslate(mergeGap) })
    .catch(console.error)
  }, [apiResponse, mergeGap])

  const classifyBoxCrop = useCallback(async (box) => {
    if (!imageFile) return box
    try {
      let fileToSend = imageFile
      if (displayImageURL && displayImageURL !== imageURL) {
        const res = await fetch(displayImageURL)
        const blob = await res.blob()
        fileToSend = new File([blob], 'region_crop.jpg', { type: 'image/jpeg' })
      }
      const form = new FormData()
      form.append('file', fileToSend)
      form.append('x', Math.round(box.x))
      form.append('y', Math.round(box.y))
      form.append('w', Math.round(box.w))
      form.append('h', Math.round(box.h))
      if (imageFile?.name) form.append('filename', imageFile.name)

      const res = await fetch(`${BACKEND_URL}/api/classify-crop`, { method: 'POST', body: form })
      const data = await res.json()
      if (res.ok) {
        return {
          ...box,
          modern_tamil: data.modern_tamil || box.modern_tamil || '?',
          confidence: data.confidence || 0.85,
          top3: data.top3 || [],
        }
      }
    } catch (err) {
      console.error('Classification error:', err)
    }
    return box
  }, [imageFile, displayImageURL, imageURL])

  const handleSplitBox = useCallback(async (wordId) => {
    setPopover(null)
    if (!apiResponse || !apiResponse.words) return
    const target = apiResponse.words.find(w => w.id === wordId)
    if (!target) return

    showToast(t(`Reading the two halves of #${wordId}…`, `#${wordId} இரண்டு பாதிகளும் படிக்கப்படுகின்றன…`))
    const halfW = Math.max(5, Math.round(target.w / 2))
    const nextId = (apiResponse.words.reduce((max, w) => Math.max(max, w.id), 0) || 0) + 1

    const rawB1 = { ...target, w: halfW }
    const rawB2 = { ...target, id: nextId, x: target.x + halfW, w: target.w - halfW }

    // Run both split halves through ResNet classifier!
    const [classifiedB1, classifiedB2] = await Promise.all([
      classifyBoxCrop(rawB1),
      classifyBoxCrop(rawB2)
    ])

    const unsortedWords = apiResponse.words.flatMap(w => w.id === wordId ? [classifiedB1, classifiedB2] : [w])
    const updatedWords  = sortInscriptionWords(unsortedWords)
    const updatedSeq    = updatedWords.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
    const updatedAlts   = generateAlternativeSentences(updatedWords, corrections)

    setApiResponse(prev => ({
      ...prev,
      words: updatedWords,
      word_count: updatedWords.length,
      full_sentence: updatedSeq,
      raw_sentence: updatedSeq,
      alternative_sentences: updatedAlts,
    }))
    showToast(t(`Box split: ${classifiedB1.modern_tamil}, ${classifiedB2.modern_tamil}`, `கட்டம் பிரிக்கப்பட்டது: ${classifiedB1.modern_tamil}, ${classifiedB2.modern_tamil}`))
  }, [apiResponse, classifyBoxCrop, corrections])

  const handleBoxesEdited = useCallback(async (newWords) => {
    if (!apiResponse || !apiResponse.words) return
    const resizedWord = newWords.find(nw => {
      const orig = apiResponse.words.find(ow => ow.id === nw.id)
      return orig && (orig.x !== nw.x || orig.y !== nw.y || orig.w !== nw.w || orig.h !== nw.h)
    })

    let updatedWords = newWords
    if (resizedWord) {
      showToast(t(`Reading resized box #${resizedWord.id}…`, `#${resizedWord.id} கட்டம் மீண்டும் படிக்கப்படுகிறது…`))
      const reClassified = await classifyBoxCrop(resizedWord)
      updatedWords = newWords.map(w => w.id === reClassified.id ? reClassified : w)
    }

    updatedWords = sortInscriptionWords(updatedWords)
    const updatedSeq  = updatedWords.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
    const updatedAlts = generateAlternativeSentences(updatedWords, corrections)

    setApiResponse(prev => ({
      ...prev,
      words: updatedWords,
      full_sentence: updatedSeq,
      raw_sentence: updatedSeq,
      alternative_sentences: updatedAlts,
    }))
  }, [apiResponse, classifyBoxCrop, corrections])

  const handleSyncTranslation = useCallback(() => {
    const rawActiveWords = apiResponse?.words || words
    if (!rawActiveWords || rawActiveWords.length === 0) return
    const activeWords = sortInscriptionWords(rawActiveWords)
    const updatedSentence = activeWords.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
    const updatedAlts = generateAlternativeSentences(activeWords, corrections)

    setApiResponse(prev => ({
      ...prev,
      words: activeWords,
      raw_sentence: updatedSentence,
      full_sentence: updatedSentence,
      alternative_sentences: updatedAlts,
    }))

    showToast(t('Reading updated', 'முடிவு புதுப்பிக்கப்பட்டது'))
  }, [apiResponse, words, corrections])

  const handleRemoveBox = useCallback((wordId) => {
    setPopover(null)
    if (!apiResponse?.words) return
    const word = apiResponse.words.find(w => w.id === wordId)
    const updatedWords = sortInscriptionWords(apiResponse.words.filter(w => w.id !== wordId))
    const updatedSeq   = updatedWords.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
    const updatedAlts  = generateAlternativeSentences(updatedWords, corrections)

    setApiResponse(prev => ({
      ...prev,
      words: updatedWords,
      word_count: updatedWords.length,
      full_sentence: updatedSeq,
      raw_sentence: updatedSeq,
      alternative_sentences: updatedAlts,
    }))
    showToast(t(`Box #${wordId} deleted`, `#${wordId} கட்டம் நீக்கப்பட்டது`))
    if (word) {
      fetch(`${BACKEND_URL}/api/remember`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word_id: word.id, modern_tamil: '__IGNORE__' })
      }).catch(console.error)
    }
  }, [apiResponse, corrections])

  const handleManualBoxAdded = useCallback(async (newBox) => {
    setIsAddingBox(false)
    if (!apiResponse || !imageFile) return
    showToast(t('Reading the new box…', 'புதிய கட்டம் படிக்கப்படுகிறது…'))
    try {
      let fileToSend = imageFile
      if (displayImageURL && displayImageURL !== imageURL) {
        const res = await fetch(displayImageURL)
        const blob = await res.blob()
        fileToSend = new File([blob], 'region_crop.jpg', { type: 'image/jpeg' })
      }
      const form = new FormData()
      form.append('file', fileToSend)
      form.append('x', Math.round(newBox.x))
      form.append('y', Math.round(newBox.y))
      form.append('w', Math.round(newBox.w))
      form.append('h', Math.round(newBox.h))
      if (imageFile?.name) form.append('filename', imageFile.name)

      const res = await fetch(`${BACKEND_URL}/api/classify-crop`, { method: 'POST', body: form })
      const data = await res.json()
      if (res.ok) {
        const nextId = (apiResponse.words.reduce((max, w) => Math.max(max, w.id), 0) || 0) + 1
        const lineForBox = apiResponse.words.find(w => Math.abs((w.y + w.h / 2) - (newBox.y + newBox.h / 2)) < Math.max(w.h, newBox.h) * 0.6)?.line || 1
        const newWord = {
          id: nextId,
          x: Math.round(newBox.x), y: Math.round(newBox.y),
          w: Math.round(newBox.w), h: Math.round(newBox.h),
          modern_tamil: data.modern_tamil || '?',
          confidence: data.confidence || 0.85,
          line: lineForBox, is_unknown: false,
        }
        const updatedWords = sortInscriptionWords([...apiResponse.words, newWord])
        const updatedSeq   = updatedWords.map(w => corrections[w.id] ?? w.modern_tamil).filter(c => c && c !== '?').join(' ')
        const updatedAlts  = generateAlternativeSentences(updatedWords, corrections)

        setApiResponse(prev => ({
          ...prev,
          words: updatedWords,
          word_count: updatedWords.length,
          full_sentence: updatedSeq,
          raw_sentence: updatedSeq,
          alternative_sentences: updatedAlts,
        }))
        showToast(t(`Box added: ${newWord.modern_tamil}`, `கட்டம் சேர்க்கப்பட்டது: ${newWord.modern_tamil}`))
      }
    } catch (err) {
      console.error(err)
      showToast(t('Could not read that box', 'அந்தக் கட்டத்தைப் படிக்க முடியவில்லை'), false)
    }
  }, [apiResponse, imageFile, displayImageURL, imageURL, corrections])




  // ── Workspace ─────────────────────────────────────────────────────────────
  const openPopover = (wordId, x, y) => {
    const word = words.find(w => w.id === wordId)
    if (word) setPopover({ word, x, y })
  }
  const lineCount = new Set(words.map(w => w.line ?? 1)).size
  const editedCount = words.filter(w => corrections[w.id] !== undefined).length
  const lowCount = words.filter(w => corrections[w.id] === undefined && Math.round((w.confidence || 0) * 100) < LOW_CONFIDENCE).length
  const showMarked = canvasViewMode === 'both' || canvasViewMode === 'detection'
  const showOriginal = canvasViewMode === 'both' || canvasViewMode === 'original'

  const step = !imageFile ? 0 : !apiResponse ? 1 : (aiRefinedState || apiResponse?.ai_refined_sentence) ? 3 : 2
  const renderWorkspace = () => (
    <AdminPage
      wide
      title={t('Verification workstation', 'சரிபார்ப்புப் பணியிடம்')}
      steps={(
        <ol className="wsp-steps" aria-label={t('Progress', 'முன்னேற்றம்')}>
          {[t('Upload', 'பதிவேற்றம்'), t('Mark characters', 'எழுத்துகளைக் குறி'), t('Verify', 'சரிபார்'), t('Translate', 'மொழிபெயர்')].map((s, i) => (
            <li key={s} className={i < step ? 'is-done' : i === step ? 'is-now' : undefined} aria-current={i === step ? 'step' : undefined}>
              <span aria-hidden="true">{i < step ? '✓' : i + 1}</span>{s}
            </li>
          ))}
        </ol>
      )}
    >
    <div className="adm-stack">

      {service && !service.ok && (
        <div className="alert alert-error" role="alert">
          {t('The recognition service is not reachable. Start the backend server, then reload this page.', 'எழுத்து அறியும் சேவையுடன் இணைக்க முடியவில்லை. பேக்எண்ட் சர்வரைத் தொடங்கி, இந்தப் பக்கத்தை ரீலோட் செய்யுங்கள்.')}
        </div>
      )}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <UploadZone
        onFileSelect={handleFileSelect}
        onTranslate={() => handleTranslate(mergeGap)}
        imageFile={imageFile}
        imageURL={imageURL}
        isLoading={isLoading || isRefetching}
      />

      {(isLoading || isRefetching) && <LoadingOverlay refetching={isRefetching} />}

      {displayImageURL && regionMode && (
        <RegionSelector
          imageSrc={imageURL}
          onConfirmCrop={(region) => {
            setSelectedRegion(region)
            handleTranslate(mergeGap, region)
          }}
          onCancel={() => setRegionMode(false)}
        />
      )}

      {displayImageURL && !regionMode && (
        <>
          <div className="panel toolbar" role="toolbar" aria-label={t('Image tools', 'படக் கருவிகள்')}>
            <div className="btn-group">
              {[
                ['both', t('Both views', 'இரு காட்சிகள்')],
                ['detection', t('Marked', 'குறித்தவை')],
                ['original', t('Original', 'அசல் படம்')],
              ].map(([id, label]) => (
                <button key={id} className="btn" aria-pressed={canvasViewMode === id} onClick={() => setCanvasViewMode(id)}>{label}</button>
              ))}
            </div>

            <div className="btn-group" aria-label={t('Zoom', 'ஜூம்')}>
              <button className="btn" aria-label={t('Zoom out', 'சிறிதாக்கு')} onClick={() => setZoomLevel(z => Math.max(0.6, +(z - 0.2).toFixed(1)))}>−</button>
              <button className="btn" title={t('Reset zoom', 'பழைய அளவு')} onClick={() => setZoomLevel(1.0)}>{Math.round(zoomLevel * 100)}%</button>
              <button className="btn" aria-label={t('Zoom in', 'பெரிதாக்கு')} onClick={() => setZoomLevel(z => Math.min(2.5, +(z + 0.2).toFixed(1)))}>+</button>
            </div>

            <span className="toolbar-spacer" />

            {isCroppedView && (
              <button className="btn" onClick={handleResetToFullImage}>{t('Show full image', 'முழுப் படம்')}</button>
            )}
            <button className="btn" onClick={() => { setRegionMode(true); setSelectedRegion(null) }}>{t('Select region', 'பகுதியைத் தேர்வு செய்')}</button>
            <button
              className="btn"
              aria-pressed={isAddingBox}
              disabled={!apiResponse}
              onClick={() => {
                setIsAddingBox(a => !a)
                if (canvasViewMode === 'original') setCanvasViewMode('detection')
              }}
            >
              {isAddingBox ? t('Drag on image to draw', 'படத்தின் மேல் இழுத்து வரையுங்கள்') : t('Add box', 'கட்டம் சேர்')}
            </button>
            <button className="btn" disabled={!apiResponse} onClick={handleSyncTranslation}>{t('Update reading', 'முடிவைப் புதுப்பி')}</button>
          </div>

          {hasResult && (
            <dl className="panel summary">
              <div><dt>{t('Characters', 'எழுத்துகள்')}</dt><dd>{words.length}</dd></div>
              <div><dt>{t('Lines', 'வரிகள்')}</dt><dd>{lineCount}</dd></div>
              <div><dt>{t('To check', 'சரிபார்க்க')}</dt><dd>{lowCount}</dd></div>
              <div><dt>{t('Edited', 'திருத்தப்பட்டவை')}</dt><dd>{editedCount}</dd></div>
            </dl>
          )}

          <div className="workspace-grid">
            <div className="viewer-stack">
              {showMarked && (
                <section className="panel">
                  <div className="panel-header">
                    <h3>{t('Marked characters', 'குறித்த எழுத்துகள்')}</h3>
                    <span className="muted small">{t('Select a box to correct it; drag its edges to resize.', 'திருத்த ஒரு கட்டத்தைத் தொடுங்கள்; அளவை மாற்ற அதன் ஓரத்தை இழுங்கள்.')}</span>
                  </div>
                  <InscriptionCanvas
                    imageURL={displayImageURL}
                    words={words}
                    imageWidth={apiResponse?.image_width}
                    imageHeight={apiResponse?.image_height}
                    hoveredWordId={hoveredWordId}
                    onWordHover={setHoveredWordId}
                    onWordClick={openPopover}
                    onBoxesEdited={handleBoxesEdited}
                    onAddBoxComplete={handleManualBoxAdded}
                    isAddingBox={isAddingBox}
                    corrections={corrections}
                    zoomLevel={zoomLevel}
                  />
                  {words.length > 0 && (
                    <div className="legend">
                      <span style={{ '--swatch': '#1d4f8c' }}>{t('Recognised', 'அடையாளம் கண்டவை')}</span>
                      <span style={{ '--swatch': '#b26a00' }}>{t('To check', 'சரிபார்க்க')}</span>
                      <span style={{ '--swatch': '#1f7a4a' }}>{t('From a saved correction', 'சேமித்த திருத்தம்')}</span>
                      <span style={{ '--swatch': '#c1121f' }}>{t('Selected', 'தேர்வு செய்தது')}</span>
                    </div>
                  )}
                </section>
              )}

              {showOriginal && (
                <section className="panel">
                  <div className="panel-header">
                    <h3>{t('Original image', 'அசல் படம்')}</h3>
                    <span className="muted small">{t('Point at a character to magnify it.', 'பெரிதாகப் பார்க்க எழுத்தின் மேல் மவுஸை வையுங்கள்.')}</span>
                  </div>
                  <OriginalImageViewer
                    imageURL={displayImageURL}
                    words={words}
                    imageWidth={apiResponse?.image_width}
                    imageHeight={apiResponse?.image_height}
                    hoveredWordId={hoveredWordId}
                    onWordHover={setHoveredWordId}
                    corrections={corrections}
                    zoomLevel={zoomLevel}
                  />
                </section>
              )}
            </div>

            <TranslationPanel
              words={words}
              hoveredWordId={hoveredWordId}
              onWordHover={setHoveredWordId}
              corrections={corrections}
              onWordClick={openPopover}
            />
          </div>

          <SentenceOutput
            fullSentence={effectiveFullSentence}
            rawSentence={apiResponse?.raw_sentence}
            aiRefinedSentence={aiRefinedState || apiResponse?.ai_refined_sentence}
            modernTamilSentence={aiModernTamilSentenceState || apiResponse?.modern_tamil_sentence}
            englishTranslation={aiEnglishTranslationState || apiResponse?.english_translation}
            tamilMeaning={aiTamilMeaningState}
            plainEnglish={aiPlainEnglishState}
            aiMeaning={aiMeaningState || apiResponse?.ai_meaning}
            englishMeaning={aiEnglishMeaningState || apiResponse?.english_meaning}
            aiWordBreakdown={aiWordBreakdownState.length ? aiWordBreakdownState : (apiResponse?.ai_word_breakdown || [])}
            aiLineBreakdown={aiLineBreakdownState.length ? aiLineBreakdownState : (apiResponse?.line_breakdown || [])}
            alternativeSentences={effectiveAlternatives}
            onRefineAI={handleRefineAI}
            isRefiningAI={isRefiningAI}
          />
        </>
      )}

      {popover && (
        <CorrectionPopover
          word={popover.word}
          position={{ x: popover.x, y: popover.y }}
          onCorrect={(wordId, newChar) => { handleCorrect(wordId, newChar); setPopover(null) }}
          onClose={() => setPopover(null)}
          onForgetMemory={handleForgetMemory}
          onRemoveBox={handleRemoveBox}
          onSplitBox={handleSplitBox}
        />
      )}
    </div>
    </AdminPage>
  )

  return (
    <LangContext.Provider value={lang}>
    <SetLangContext.Provider value={setLang}>
      <Navbar activePage={activePage} setActivePage={setActivePage} session={session} onSignOut={signOut} />

      {toast && <Toast msg={toast.msg} ok={toast.ok} />}

      <main id="main" key={role === 'admin' ? 'admin' : 'visitor'} className={role === 'admin' ? 'page-enter' : undefined}>
        {activePage === 'landing' && (
          <LandingPage
            session={session}
            onSignedIn={s => { if (roleOf(s) === 'admin') setActivePageRaw('translator') }}
          />
        )}
        {activePage === 'chamber' && (
          <ReadingChamber initialFile={chamberFile} onReturnToTemple={() => { setChamberFile(null); setActivePage('landing') }} />
        )}
        {role === 'admin' && (
          <Suspense fallback={<AdminLoading />}>
            {activePage === 'translator' && renderWorkspace()}
            {activePage === 'memory' && <MemoryStudio />}
            {activePage === 'dataset' && <DatasetStudio />}
            {activePage === 'users' && <AdminUsers />}
            {activePage === 'reports' && <AdminReports />}
            {activePage === 'system' && <AdminSystem />}
          </Suspense>
        )}
      </main>

      {/* the walk has its own ending, and the plain workspace its own page */}
      {role === 'admin' && <Footer tone="light" />}
    </SetLangContext.Provider>
    </LangContext.Provider>
  )
}
