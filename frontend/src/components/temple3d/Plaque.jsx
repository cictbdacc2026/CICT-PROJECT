import { useLang } from '../../i18n'
import LangSwitch from '../LangSwitch'

// The notice board on the way to the workspace: four things that make a good
// reading, and why. The same words are cut and gilded on a black granite slab
// in the scene (plaqueArt.js), so they can be read from across the floor as
// the visitor walks up. On a narrow screen, where the slab runs past the
// sides, the visitor reads along it, a panel at a time (path.js), and this
// page copy is laid over its whole face, crisp, in the same five panels: the
// heading, with a cue to read on, and the four rules.

// the rules' numbers, each in a gilded ring
export const NUMS = ['1', '2', '3', '4']
export const KICKER = ['Before you enter the workspace', 'பணியிடத்துக்குள் போகும் முன்']
export const TITLE = ['Four things for a good reading', 'நல்ல முடிவுக்கு நான்கு குறிப்புகள்']
// the cue on the heading's panel, when the slab is read along its length
export const ALONG = ['Scroll to read on', 'ஸ்க்ரோல் செய்து தொடர்ந்து படியுங்கள்']
export const FOOT = ['Scroll on: the doors ahead open onto your workspace.',
  'தொடர்ந்து ஸ்க்ரோல் செய்யுங்கள்: முன்னால் உள்ள கதவுகள் உங்கள் பணியிடத்துக்குத் திறக்கும்.']
export const RULES = [
  {
    head: ['A clear photo of a real inscription', 'உண்மையான கல்வெட்டின் தெளிவான படம்'],
    body: ['Use a photo of a historic inscription: stone, copper plate, paper copy (estampage) or palm leaf. Keep the letters sharp, with no blur and no flash glare.',
      'கல், செப்பேடு, காகிதப் படி அல்லது ஓலைச்சுவடியில் உள்ள பழைய கல்வெட்டின் படம் வேண்டும். எழுத்துகள் மங்கலாக இல்லாமல், ஃபிளாஷ் வெளிச்சம் படாமல் இருக்கட்டும்.'],
  },
  {
    head: ['Straight on, and flat', 'நேராக, சமமாக எடுங்கள்'],
    body: ['Stand square to the wall and hold the camera level. A slanted view bends the lines, and the letters at the edges are lost.',
      'சுவருக்கு நேர் எதிரே நின்று கேமராவைச் சமமாகப் பிடியுங்கள். சாய்வாக எடுத்தால் வரிகள் வளைந்து, ஓரத்து எழுத்துகள் தெளிவில்லாமல் போகும்.'],
  },
  {
    head: ['Only the writing, close up', 'எழுத்துகள் மட்டும், அருகில்'],
    body: ['Fill the picture with the letters; leave out sky, floor and people. Even light, or low light from one side, shows the cuts best.',
      'படம் முழுவதும் எழுத்துகளே இருக்கட்டும்; வானம், தரை, ஆட்கள் வேண்டாம். சீரான வெளிச்சம் அல்லது ஒரு பக்கத்திலிருந்து வரும் வெளிச்சம் நல்லது.'],
  },
  {
    head: ['Choose lines, not the whole wall', 'முழுச் சுவர் வேண்டாம், வரிகளைத் தேர்வு செய்யுங்கள்'],
    body: ['An inscription runs along the whole wall, one long line after another, so a photo holds only a stretch of each sentence. Choose the lines you want: each is read on its own and gives its clearest meaning.',
      'கல்வெட்டு வரிகள் சுவர் முழுவதும் நீண்டு செல்லும்; ஒரு படத்தில் ஒவ்வொரு வாக்கியத்தின் ஒரு பகுதி மட்டுமே இருக்கும். வேண்டிய வரிகளைத் தேர்வு செய்தால், ஒவ்வொன்றும் தனியாகப் படிக்கப்பட்டுத் தெளிவான பொருள் கிடைக்கும்.'],
  },
]

export default function Plaque({ anchorRef, live }) {
  const { t } = useLang()
  return (
    <div ref={anchorRef} className={`tj-plaque${live ? ' is-live' : ''}`} inert={live ? undefined : ''}>
      <div className="plq">
        <header className="plq-head">
          <LangSwitch tone="stone" />
          <p className="plq-kicker">{t(...KICKER)}</p>
          <h2 id="tj-guide-title" className="plq-title">{t(...TITLE)}</h2>
          <span className="plq-mark" aria-hidden="true">
            <svg viewBox="0 0 24 20" width="1em" height="0.84em"><circle cx="12" cy="4.5" r="3" /><circle cx="5.5" cy="14.5" r="3" /><circle cx="18.5" cy="14.5" r="3" /></svg>
          </span>
          <p className="plq-along" aria-hidden="true">
            {/* the chevron kept on the line of the last word */}
            {t(...ALONG).replace(/\s+\S+$/, '')}{' '}
            <span className="plq-along-end">{t(...ALONG).match(/\S+$/)?.[0]}<span className="plq-along-cue" /></span>
          </p>
        </header>
        <ol className="plq-rules" data-lenis-prevent>
          {RULES.map((r, i) => (
            <li key={i}>
              <span className="plq-num" aria-hidden="true">{NUMS[i]}</span>
              <h3>{t(...r.head)}</h3>
              <p>{t(...r.body)}</p>
            </li>
          ))}
        </ol>
        <p className="plq-foot">
          <span>{t(...FOOT)}</span>
          <span className="plq-cue" aria-hidden="true" />
        </p>
      </div>
    </div>
  )
}
