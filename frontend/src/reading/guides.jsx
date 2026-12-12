import { MAX_REGIONS } from './Picture'

// What both sites show before and after a photo is taken: the guide to
// photographing an inscription (its drawing and its four tips), and the three
// ways to read a photo with a small drawing for each. The temple site's
// workspace (Workspace.jsx, Camera.jsx) and the phone site (mobile/ReadTab.jsx)
// share them, so the two say the same thing.

export const GUIDE_TIPS = [
  {
    icon: <><rect x="4" y="5" width="16" height="14" rx="1.5" /><path d="M12 9v6M9 12h6" /></>,
    title: ['Straight on', 'நேராக எடுங்கள்'],
    text: ['Face the stone squarely and hold the camera level, not tilted up or to one side.',
      'கல்லுக்கு நேர் எதிரே நின்று, கேமராவை மேலோ பக்கவாட்டிலோ சாய்க்காமல் நேராகப் பிடியுங்கள்.'],
  },
  {
    icon: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><path d="M8 10h8M8 14h6" /></>,
    title: ['Fill the frame', 'சட்டம் நிறைய'],
    text: ['Come close, so the letters fill the picture with a little stone round the edge.',
      'எழுத்துகள் படம் முழுவதும் வரும் அளவுக்கு அருகில் செல்லுங்கள்; ஓரங்களில் சிறிது கல் தெரியட்டும்.'],
  },
  {
    icon: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></>,
    title: ['Soft side light', 'பக்க வெளிச்சம்'],
    text: ['Daylight from one side shows the carving best. Turn the flash off and keep your shadow off the letters.',
      'ஒரு பக்கத்திலிருந்து வரும் பகல் வெளிச்சத்தில் செதுக்கல் நன்றாகத் தெரியும். ஃபிளாஷை அணைத்து, உங்கள் நிழல் எழுத்துகளில் விழாமல் பாருங்கள்.'],
  },
  {
    icon: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2.5" /><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" /></>,
    title: ['Hold still', 'அசையாமல் பிடியுங்கள்'],
    text: ['Keep the camera steady and wait for the letters to come sharp before you take the photo.',
      'கேமராவை அசையாமல் வைத்து, எழுத்துகள் தெளிவாகும் வரை காத்திருந்து பிறகு படம் எடுங்கள்.'],
  },
]

// A good photo, drawn: the stone square on, its lines of letters filling the
// frame, the daylight coming from one side.
export function GoodShot({ className = 'wsp-guide-art' }) {
  const rows = [44, 62, 80, 98, 116]
  return (
    <svg className={className} viewBox="0 0 240 170" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="wsp-guide-light" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff6e2" stopOpacity="0.75" />
          <stop offset="0.65" stopColor="#fff6e2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect className="stone" x="34" y="26" width="172" height="118" rx="5" />
      <rect x="34" y="26" width="172" height="118" rx="5" fill="url(#wsp-guide-light)" />
      {rows.map((y, i) => (
        <path key={y} className="letters" d={`M50 ${y}h${130 - (i % 3) * 14}`} strokeDasharray={['9 5 4 5 12 6', '5 4 10 5 7 6', '11 6 6 4 8 5'][i % 3]} />
      ))}
      <g className="frame">
        <path d="M22 40V16h24M194 16h24v24M218 130v24h-24M46 154H22v-24" />
      </g>
      <g className="sun">
        <circle cx="9" cy="85" r="5.5" />
        <path d="M19 78l7-3M20 85h7M19 92l7 3" />
      </g>
    </svg>
  )
}

export const READ_MODES = [
  {
    key: 'lines',
    title: ['Choose lines', 'வரிகளைத் தேர்வு செய்'],
    short: ['Lines', 'வரிகள்'],
    badge: ['Best results', 'சிறந்த முடிவு'],
    what: ['Tap the numbered lines you want to read.', 'படிக்க வேண்டிய வரிகளை அவற்றின் எண்ணைத் தொட்டுத் தேர்வு செய்யுங்கள்.'],
    points: [
      ['Each line is read on its own', 'ஒவ்வொரு வரியும் தனியாகப் படிக்கப்படும்'],
      ['The clearest meaning for that part', 'அந்தப் பகுதிக்குத் தெளிவான பொருள் கிடைக்கும்'],
    ],
  },
  {
    key: 'regions',
    title: ['Mark an area', 'பகுதியைக் குறி'],
    short: ['Area', 'பகுதி'],
    what: ['Draw a box around the letters you want.', 'வேண்டிய எழுத்துகளைச் சுற்றி ஒரு கட்டம் வரையுங்கள்.'],
    points: [
      ['Good for one word or a worn patch', 'ஒரு சொல் அல்லது தேய்ந்த இடத்துக்கு ஏற்றது'],
      [`When lines are not found · up to ${MAX_REGIONS} areas`, `வரிகள் கிடைக்காதபோது · ${MAX_REGIONS} பகுதிகள் வரை`],
    ],
  },
  {
    key: 'whole',
    title: ['Whole photo', 'முழுப் படம்'],
    short: ['Whole', 'முழுவதும்'],
    what: ['Reads every line, from top to bottom.', 'எல்லா வரிகளையும் மேலிருந்து கீழாகப் படிக்கும்.'],
    points: [
      ['A quick overview of the photo', 'படத்தின் விரைவான சுருக்கம்'],
      ['Sentences may break at the edges', 'படத்தின் ஓரங்களில் வாக்கியங்கள் அறுபடலாம்'],
    ],
  },
]

// A small drawing for each way: lines, a marked area, the whole photo.
export function ModeIcon({ kind, className = 'wsp-mode-icon' }) {
  return (
    <svg className={className} viewBox="0 0 40 28" aria-hidden="true" focusable="false">
      {[6, 14, 22].map((y, i) => (
        <line key={y} x1="3" x2="37" y1={y} y2={y} className={kind === 'lines' && i === 1 ? 'is-on' : undefined} />
      ))}
      {kind === 'regions' && <rect x="12" y="9.5" width="15" height="9" className="is-on" />}
      {kind === 'whole' && <rect x="1" y="1" width="38" height="26" rx="1.5" className="is-on" />}
    </svg>
  )
}
