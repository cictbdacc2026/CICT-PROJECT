import { useRef, useState } from 'react'
import { useLang } from '../i18n'
import { CameraIcon, useCamera } from '../reading/Camera'

// The workstation's upload: the same drop area as the reader's workspace,
// with the camera (its guide first); once a photo is chosen, a card with
// the photo, Change and Analyse.

const ACCEPT = 'image/jpeg,image/png,image/webp'

function fmt(bytes) {
  if (bytes < 1024)        return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function UploadIcon({ small = false }) {
  if (small) {
    return (
      <svg className="wsp-btn-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M10 13V3.5M6 7.5l4-4 4 4M3.5 12.5v2A1.5 1.5 0 0 0 5 16h10a1.5 1.5 0 0 0 1.5-1.5v-2" />
      </svg>
    )
  }
  return (
    <svg className="wsp-upload-icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect x="5" y="9" width="38" height="30" rx="3" />
      <path d="M5 33l10-9 8 7 6-5 14 11" />
      <path d="M33 4v14M27 10l6-6 6 6" className="arrow" />
    </svg>
  )
}

export default function UploadZone({ onFileSelect, onTranslate, imageFile, imageURL, isLoading }) {
  const { t } = useLang()
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)

  function handle(file) {
    if (file && file.type.startsWith('image/')) onFileSelect(file)
  }
  const browse = () => inputRef.current?.click()
  const camera = useCamera(handle, browse)

  const dropProps = {
    onDragOver: (e) => { e.preventDefault(); setDragging(true) },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false) },
    onDrop: (e) => { e.preventDefault(); setDragging(false); handle(e.dataTransfer.files?.[0]) },
  }

  const input = (
    <input ref={inputRef} type="file" accept={ACCEPT} hidden onChange={(e) => { handle(e.target.files?.[0]); e.target.value = '' }} />
  )

  // the inputs and the camera's dialogs stay outside the drop area, so their
  // clicks never reach its own
  if (!imageFile) {
    return (
      <>
      {input}
      <div className={`wsp-drop${dragging ? ' is-over' : ''}`} onClick={browse} role="presentation" {...dropProps}>
        <UploadIcon />
        <h2>{t('Upload a photo of the inscription', 'கல்வெட்டின் படத்தைப் பதிவேற்றுங்கள்')}</h2>
        <p className="wsp-drop-sub">{t('Drag and drop it here, choose it from your device, or take one with your camera.', 'படத்தை இங்கே இழுத்து விடுங்கள், உங்கள் சாதனத்திலிருந்து தேர்வு செய்யுங்கள், அல்லது கேமராவில் படம் எடுங்கள்.')}</p>
        <div className="wsp-drop-actions">
          <button type="button" className="wsp-btn wsp-btn--primary" onClick={e => { e.stopPropagation(); browse() }}>
            <UploadIcon small />{t('Choose photo', 'படத்தைத் தேர்வு செய்')}
          </button>
          <button type="button" className="wsp-btn" onClick={e => { e.stopPropagation(); camera.open() }}>
            <CameraIcon />{t('Take a photo', 'படம் எடு')}
          </button>
        </div>
        <p className="wsp-drop-meta">{t('JPEG, PNG or WebP', 'JPEG, PNG அல்லது WebP')}</p>
      </div>
      {camera.ui}
      </>
    )
  }

  return (
    <>
    {input}
    <div className={`wsp-card adm-file${dragging ? ' is-over' : ''}`} {...dropProps}>
      {imageURL && <img src={imageURL} alt="" />}
      <div className="adm-file-name">
        <strong>{imageFile.name}</strong>
        <span>{fmt(imageFile.size)}</span>
      </div>
      <div className="adm-file-actions">
        <button type="button" className="wsp-btn" onClick={browse}>{t('Change photo', 'படத்தை மாற்று')}</button>
        <button type="button" className="wsp-btn" onClick={camera.open}><CameraIcon />{t('New photo', 'புதிய படம்')}</button>
        <button type="button" className="wsp-btn wsp-btn--primary" onClick={onTranslate} disabled={isLoading}>
          {isLoading ? t('Analysing…', 'படிக்கிறது…') : t('Analyse image', 'படத்தைப் படி')}
        </button>
      </div>
    </div>
    {camera.ui}
    </>
  )
}
