import { useRef, useEffect, useCallback } from 'react'

/**
 * OriginalImageViewer
 *
 * - Shows the original uploaded image clean (no boxes by default)
 * - When a character is hovered from the Translation Panel:
 *     • Draws a glowing spotlight box on the image at that character's position
 *     • Shows a large zoomed-in magnifier panel (4×) in the top-right corner
 *     • Auto-scrolls to bring the character into view
 */
export default function OriginalImageViewer({
  imageURL,
  words,
  imageWidth,
  imageHeight,
  hoveredWordId,
  onWordHover,
  corrections = {},
  zoomLevel = 1.0,
}) {
  const containerRef = useRef(null)
  const imgRef       = useRef(null)
  const canvasRef    = useRef(null)   // spotlight overlay
  const zoomRef      = useRef(null)   // magnifier canvas

  // ── Spotlight overlay ─────────────────────────────────────────────────────
  const drawSpotlight = useCallback(() => {
    const canvas = canvasRef.current
    const img    = imgRef.current
    if (!canvas || !img || img.naturalWidth === 0) return

    const { width, height } = img.getBoundingClientRect()
    canvas.width  = width
    canvas.height = height

    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, width, height)

    if (!hoveredWordId || !words.length || !imageWidth || !imageHeight) return

    const word = words.find(w => w.id === hoveredWordId)
    if (!word) return

    const natW = img.naturalWidth || imageWidth || 1
    const natH = img.naturalHeight || imageHeight || 1
    const scaleX = width  / natW
    const scaleY = height / natH

    // Add generous padding around the character so it is never clipped
    const pad = 6
    const x = Math.max(0, Math.round(word.x * scaleX) - pad)
    const y = Math.max(0, Math.round(word.y * scaleY) - pad)
    const w = Math.min(width  - x, Math.round(word.w * scaleX) + pad * 2)
    const h = Math.min(height - y, Math.round(word.h * scaleY) + pad * 2)

    // ── Dim everything outside the box (light dim so text is still readable) ─
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(0,     0,     width, y)           // top
    ctx.fillRect(0,     y + h, width, height - y - h) // bottom
    ctx.fillRect(0,     y,     x,     h)           // left
    ctx.fillRect(x + w, y,     width - x - w, h)  // right

    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth   = 3
    ctx.strokeRect(x, y, w, h)
    ctx.strokeStyle = '#c1121f'
    ctx.lineWidth   = 1.5
    ctx.strokeRect(x, y, w, h)

    // ── Small label below the box ──────────────────────────────────────────
    const displayChar = corrections[word.id] ?? word.modern_tamil ?? '?'
    const label = `#${word.id}  ${displayChar}`
    ctx.font     = '600 13px "Noto Sans Tamil", "Noto Sans", sans-serif'
    const tw = ctx.measureText(label).width
    const bx = x
    const by = (y + h + 4 + 22 < height) ? y + h + 4 : y - 28
    const bw = tw + 14

    ctx.fillStyle   = '#c1121f'
    ctx.beginPath()
    ctx.rect(bx, by, bw, 22)
    ctx.fill()

    ctx.fillStyle   = '#ffffff'
    ctx.fillText(label, bx + 7, by + 15)
  }, [hoveredWordId, words, imageWidth, imageHeight, corrections])

  // ── Zoomed magnifier ──────────────────────────────────────────────────────
  const drawZoom = useCallback(() => {
    const zoomCanvas = zoomRef.current
    const img        = imgRef.current
    if (!zoomCanvas || !img || img.naturalWidth === 0) return

    const ctx = zoomCanvas.getContext('2d')
    const cw = zoomCanvas.width
    const ch = zoomCanvas.height
    ctx.clearRect(0, 0, cw, ch)

    if (!hoveredWordId || !words.length || !imageWidth || !imageHeight) return

    const word = words.find(w => w.id === hoveredWordId)
    if (!word) return

    // Scale word coordinates to natural image pixels
    const scaleX = img.naturalWidth / imageWidth
    const scaleY = img.naturalHeight / imageHeight

    const wordX = word.x * scaleX
    const wordY = word.y * scaleY
    const wordW = word.w * scaleX
    const wordH = word.h * scaleY

    // Source region in original image pixels (preserving 1:1 aspect ratio)
    const PAD = Math.round(Math.max(wordW, wordH) * 0.7)
    const srcX = Math.max(0, wordX - PAD)
    const srcY = Math.max(0, wordY - PAD)
    const srcW = Math.min(img.naturalWidth - srcX, wordW + PAD * 2)
    const srcH = Math.min(img.naturalHeight - srcY, wordH + PAD * 2)

    ctx.imageSmoothingEnabled = false   // crisp pixel rendering
    ctx.drawImage(
      img,
      srcX, srcY, srcW, srcH,
      0, 0, cw, ch
    )

    // Highlight box inside zoom canvas
    const zx = ((wordX - srcX) / srcW) * cw
    const zy = ((wordY - srcY) / srcH) * ch
    const zw = (wordW / srcW) * cw
    const zh = (wordH / srcH) * ch

    // Darken surrounding area in zoom preview
    ctx.fillStyle = 'rgba(0,0,0,0.30)'
    ctx.fillRect(0, 0, cw, Math.max(0, zy))
    ctx.fillRect(0, Math.min(ch, zy + zh), cw, ch - (zy + zh))
    ctx.fillRect(0, Math.max(0, zy), Math.max(0, zx), Math.min(ch, zh))
    ctx.fillRect(Math.min(cw, zx + zw), Math.max(0, zy), cw - (zx + zw), Math.min(ch, zh))

    ctx.strokeStyle = '#c1121f'
    ctx.lineWidth   = 2
    ctx.strokeRect(zx, zy, zw, zh)
  }, [hoveredWordId, words, imageWidth, imageHeight, corrections])

  useEffect(() => { drawSpotlight(); drawZoom() }, [drawSpotlight, drawZoom])

  // Redraw on container resize
  useEffect(() => {
    const obs = new ResizeObserver(() => { drawSpotlight(); drawZoom() })
    if (containerRef.current) obs.observe(containerRef.current)
    return () => obs.disconnect()
  }, [drawSpotlight, drawZoom])

  // Auto-scroll removed: keeping Detection View stationary while highlighting

  // ── Mouse interaction on original image ───────────────────────────────────
  function handleMouseMove(e) {
    const canvas = canvasRef.current
    const img    = imgRef.current
    if (!canvas || !img || !words.length || !imageWidth || !imageHeight) return
    const rect = canvas.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const sx = canvas.width  / imageWidth
    const sy = canvas.height / imageHeight
    let hit = null
    for (const word of [...words].reverse()) {
      if (mx >= word.x*sx && mx <= (word.x+word.w)*sx &&
          my >= word.y*sy && my <= (word.y+word.h)*sy) {
        hit = word.id; break
      }
    }
    onWordHover(hit)
  }

  const hoveredWord = words.find(w => w.id === hoveredWordId)
  const onRightHalf = hoveredWord && imageWidth && hoveredWord.x > imageWidth / 2
  const MAG = 160

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <div className="image-stage">
        <div className="image-frame" style={{ transform: zoomLevel !== 1 ? `scale(${zoomLevel})` : 'none' }}>
          <img ref={imgRef} src={imageURL} alt="Original Tamil inscription" onLoad={() => { drawSpotlight(); drawZoom() }} />
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => onWordHover(null)}
            style={{ cursor: words.length ? 'crosshair' : 'default', pointerEvents: words.length ? 'auto' : 'none' }}
          />
        </div>
      </div>

      {hoveredWord && (
        <div className="magnifier" style={onRightHalf ? { left: '0.75rem' } : { right: '0.75rem' }}>
          <canvas ref={zoomRef} width={MAG} height={MAG} />
        </div>
      )}
    </div>
  )
}
