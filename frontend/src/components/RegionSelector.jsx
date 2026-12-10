import { useRef, useState, useEffect, useCallback } from 'react'
import { useLang } from '../i18n'

export default function RegionSelector({
  imageURL,
  imageSrc,
  onConfirmCrop,
  onRegionSelect,
  onCancel,
  selectedRegion: propSelectedRegion,
}) {
  const { t } = useLang()
  const src = imageURL || imageSrc
  const containerRef = useRef(null)
  const imgRef       = useRef(null)
  const canvasRef    = useRef(null)

  const [regionPct, setRegionPct]           = useState(propSelectedRegion || null)
  const [dragging, setDragging]             = useState(false)
  const [dragStart, setDragStart]           = useState(null)
  const [activeHandle, setActiveHandle]     = useState(null)
  const [resizeStartRegion, setResizeStartRegion] = useState(null)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const img    = imgRef.current
    if (!canvas || !img) return

    const rect = img.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return

    canvas.width  = rect.width
    canvas.height = rect.height
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, rect.width, rect.height)

    if (!regionPct) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
      ctx.fillRect(0, 0, rect.width, rect.height)
      ctx.fillStyle = '#ffffff'
      ctx.font = '500 13px "Noto Sans", "Noto Sans Tamil", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(t('Drag across the image to select a region', 'பகுதியைத் தேர்வு செய்யப் படத்தின் மேல் இழுங்கள்'), rect.width / 2, rect.height / 2)
      return
    }

    const rx = (regionPct.x / 100) * rect.width
    const ry = (regionPct.y / 100) * rect.height
    const rw = (regionPct.w / 100) * rect.width
    const rh = (regionPct.h / 100) * rect.height

    // Darken background outside crop box
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'
    ctx.fillRect(0, 0, rect.width, ry)
    ctx.fillRect(0, ry + rh, rect.width, rect.height - ry - rh)
    ctx.fillRect(0, ry, rx, rh)
    ctx.fillRect(rx + rw, ry, rect.width - rx - rw, rh)

    // Highlight border around region
    ctx.strokeStyle = '#c1121f'
    ctx.lineWidth = 2
    ctx.setLineDash([6, 4])
    ctx.strokeRect(rx, ry, rw, rh)
    ctx.setLineDash([])

    // Handles
    const handles = [
      { id: 'nw', x: rx, y: ry },
      { id: 'ne', x: rx + rw, y: ry },
      { id: 'sw', x: rx, y: ry + rh },
      { id: 'se', x: rx + rw, y: ry + rh },
      { id: 'n',  x: rx + rw / 2, y: ry },
      { id: 's',  x: rx + rw / 2, y: ry + rh },
      { id: 'w',  x: rx, y: ry + rh / 2 },
      { id: 'e',  x: rx + rw, y: ry + rh / 2 },
    ]

    ctx.fillStyle   = '#ffffff'
    ctx.strokeStyle = '#c1121f'
    ctx.lineWidth   = 1.5
    const hw = 8
    handles.forEach((h) => {
      ctx.fillRect(h.x - hw / 2, h.y - hw / 2, hw, hw)
      ctx.strokeRect(h.x - hw / 2, h.y - hw / 2, hw, hw)
    })

  }, [regionPct, t])

  useEffect(() => { draw() }, [draw])

  useEffect(() => {
    const obs = new ResizeObserver(() => draw())
    if (containerRef.current) obs.observe(containerRef.current)
    return () => obs.disconnect()
  }, [draw])

  function getHitHandle(px, py) {
    if (!regionPct || !canvasRef.current) return null
    const rect = canvasRef.current.getBoundingClientRect()
    const rx = (regionPct.x / 100) * rect.width
    const ry = (regionPct.y / 100) * rect.height
    const rw = (regionPct.w / 100) * rect.width
    const rh = (regionPct.h / 100) * rect.height

    const handles = [
      { id: 'nw', x: rx, y: ry, cursor: 'nwse-resize' },
      { id: 'ne', x: rx + rw, y: ry, cursor: 'nesw-resize' },
      { id: 'sw', x: rx, y: ry + rh, cursor: 'nesw-resize' },
      { id: 'se', x: rx + rw, y: ry + rh, cursor: 'nwse-resize' },
      { id: 'n',  x: rx + rw / 2, y: ry, cursor: 'ns-resize' },
      { id: 's',  x: rx + rw / 2, y: ry + rh, cursor: 'ns-resize' },
      { id: 'w',  x: rx, y: ry + rh / 2, cursor: 'ew-resize' },
      { id: 'e',  x: rx + rw, y: ry + rh / 2, cursor: 'ew-resize' },
    ]

    const tol = 12
    return handles.find((h) => Math.abs(px - h.x) <= tol && Math.abs(py - h.y) <= tol) || null
  }

  function handlePointerDown(e) {
    e.preventDefault()
    const rect = canvasRef.current.getBoundingClientRect()
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top

    const hit = getHitHandle(px, py)
    if (hit) {
      setActiveHandle(hit.id)
      setResizeStartRegion({ ...regionPct })
      setDragStart({ x: px, y: py })
      setDragging(true)
      return
    }

    setDragging(true)
    setActiveHandle(null)
    setDragStart({ x: px, y: py })
    const startXpct = Math.max(0, Math.min(100, (px / rect.width) * 100))
    const startYpct = Math.max(0, Math.min(100, (py / rect.height) * 100))
    setRegionPct({ x: startXpct, y: startYpct, w: 0, h: 0 })
  }

  function handlePointerMove(e) {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top

    if (!dragging) {
      const hit = getHitHandle(px, py)
      canvas.style.cursor = hit ? hit.cursor : 'crosshair'
      return
    }

    if (activeHandle && resizeStartRegion && dragStart) {
      const dxPct = ((px - dragStart.x) / rect.width) * 100
      const dyPct = ((py - dragStart.y) / rect.height) * 100

      let { x, y, w, h } = resizeStartRegion
      if (activeHandle.includes('n')) { y += dyPct; h -= dyPct }
      if (activeHandle.includes('s')) { h += dyPct }
      if (activeHandle.includes('w')) { x += dxPct; w -= dxPct }
      if (activeHandle.includes('e')) { w += dxPct }

      if (w > 2 && h > 2) {
        x = Math.max(0, Math.min(100 - w, x))
        y = Math.max(0, Math.min(100 - h, y))
        setRegionPct({ x, y, w, h })
      }
      return
    }

    if (dragStart) {
      const x1 = Math.min(dragStart.x, px)
      const y1 = Math.min(dragStart.y, py)
      const wPx = Math.abs(px - dragStart.x)
      const hPx = Math.abs(py - dragStart.y)

      const x = Math.max(0, Math.min(100, (x1 / rect.width) * 100))
      const y = Math.max(0, Math.min(100, (y1 / rect.height) * 100))
      const w = Math.min(100 - x, (wPx / rect.width) * 100)
      const h = Math.min(100 - y, (hPx / rect.height) * 100)

      setRegionPct({ x, y, w, h })
    }
  }

  function handlePointerUp() {
    setDragging(false)
    setActiveHandle(null)
    setDragStart(null)
  }

  function handleConfirm() {
    if (!regionPct || regionPct.w < 2 || regionPct.h < 2) return
    const callback = onConfirmCrop || onRegionSelect
    if (callback) {
      callback(regionPct)
    }
  }

  function handleReset() {
    setRegionPct(null)
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h3>{t('Select a region', 'பகுதியைத் தேர்வு செய்')}</h3>
          <span className="muted small">{t('Drag on the image, then analyse the selection.', 'படத்தின் மேல் இழுத்துத் தேர்வு செய்து, பிறகு படிக்கச் சொல்லுங்கள்.')}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {regionPct && <button className="btn" onClick={handleReset}>{t('Clear', 'நீக்கு')}</button>}
          <button className="btn" onClick={onCancel}>{t('Cancel', 'ரத்து')}</button>
          <button className="btn btn-primary" disabled={!regionPct || regionPct.w < 2 || regionPct.h < 2} onClick={handleConfirm}>
            {t('Analyse selection', 'இந்தப் பகுதியைப் படி')}
          </button>
        </div>
      </div>

      <div ref={containerRef} className="image-stage" style={{ maxHeight: 'none' }}>
        <div className="image-frame">
          <img
            ref={imgRef}
            src={src}
            alt="Region selection"
            onLoad={draw}
            style={{ maxHeight: '72vh', userSelect: 'none', pointerEvents: 'none' }}
          />
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          />
        </div>
      </div>
    </section>
  )
}
