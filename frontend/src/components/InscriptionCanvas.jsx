import { useRef, useEffect, useCallback, useState } from 'react'
import { LOW_CONFIDENCE } from '../constants'

// One colour per meaning: unchecked, low confidence, corrected, selected.
const BOX = { normal: '#1d4f8c', low: '#b26a00', edited: '#1f7a4a', active: '#c1121f' }

export default function InscriptionCanvas({
  imageURL,
  words,
  imageWidth,
  imageHeight,
  hoveredWordId,
  onWordHover,
  onWordClick,
  onBoxesEdited,     // callback when boxes are resized
  onAddBoxComplete, // callback when a new box is drawn
  isAddingBox = false,
  corrections = {},
  zoomLevel = 1.0,
}) {
  const wrapRef   = useRef(null)
  const imgRef    = useRef(null)
  const canvasRef = useRef(null)

  // Local state for instant dragging updates
  const [localWords, setLocalWords] = useState(words)
  const [dragState, setDragState] = useState(null)
  const [drawNewState, setDrawNewState] = useState(null)
  const hasDraggedRef = useRef(false)

  // Sync prop to state when backend returns new words
  useEffect(() => {
    setLocalWords(words)
  }, [words])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const img    = imgRef.current
    if (!canvas || !img || img.naturalWidth === 0) return

    const { width, height } = img.getBoundingClientRect()
    canvas.width  = width
    canvas.height = height

    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, width, height)

    if (!localWords.length) return

    const natW = img.naturalWidth || imageWidth || 1
    const natH = img.naturalHeight || imageHeight || 1
    const scaleX = width  / natW
    const scaleY = height / natH

    for (const word of localWords) {
      const x = Math.round(word.x * scaleX)
      const y = Math.round(word.y * scaleY)
      const w = Math.round(word.w * scaleX)
      const h = Math.round(word.h * scaleY)

      const pct          = Math.round(word.confidence * 100)
      const isCorrected  = corrections[word.id] !== undefined || word.is_memorized
      const isLowConf    = !isCorrected && pct < LOW_CONFIDENCE
      const baseColor    = isCorrected ? BOX.edited : isLowConf ? BOX.low : BOX.normal
      const hovered      = word.id === hoveredWordId
      const color        = hovered ? BOX.active : baseColor

      // Fill with subtle jewel glow
      ctx.globalAlpha = hovered ? 0.2 : 0.06
      ctx.fillStyle   = color
      ctx.fillRect(x, y, w, h)

      // Border
      ctx.globalAlpha = 1
      ctx.strokeStyle  = color
      ctx.lineWidth    = hovered ? 3 : 1.5
      if (isLowConf) {
        ctx.setLineDash([4, 3])
      } else {
        ctx.setLineDash([])
      }
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
      ctx.setLineDash([])
      
      // Draw drag handles if hovered
      if (hovered) {
        ctx.fillStyle = '#ffffff'
        ctx.strokeStyle = BOX.active
        ctx.lineWidth = 1.5
        const hw = 8
        // Left center
        ctx.fillRect(x - hw/2, y + h/2 - hw/2, hw, hw)
        ctx.strokeRect(x - hw/2, y + h/2 - hw/2, hw, hw)
        // Right center
        ctx.fillRect(x + w - hw/2, y + h/2 - hw/2, hw, hw)
        ctx.strokeRect(x + w - hw/2, y + h/2 - hw/2, hw, hw)
        // Top center
        ctx.fillRect(x + w/2 - hw/2, y - hw/2, hw, hw)
        ctx.strokeRect(x + w/2 - hw/2, y - hw/2, hw, hw)
        // Bottom center
        ctx.fillRect(x + w/2 - hw/2, y + h - hw/2, hw, hw)
        ctx.strokeRect(x + w/2 - hw/2, y + h - hw/2, hw, hw)
      }

      // Label badge
      const displayChar = corrections[word.id] ?? word.modern_tamil ?? '?'
      const badgeText = `${displayChar}`
      ctx.font = '600 12px "Noto Sans Tamil", "Noto Sans", sans-serif'
      const tw = ctx.measureText(badgeText).width
      const bw = tw + 10
      const bh = 18
      const badgeY = (y - bh >= 0) ? (y - bh) : y

      ctx.globalAlpha  = hovered ? 1 : 0.9
      ctx.fillStyle    = color
      ctx.beginPath()
      ctx.rect(x, badgeY, bw, bh)
      ctx.fill()

      ctx.globalAlpha = 1
      ctx.fillStyle   = '#ffffff'
      ctx.fillText(badgeText, x + 5, badgeY + 13)

    }

    // Render preview box when user is manually drawing a new box
    if (drawNewState) {
      const nx = Math.min(drawNewState.startX, drawNewState.currX)
      const ny = Math.min(drawNewState.startY, drawNewState.currY)
      const nw = Math.abs(drawNewState.currX - drawNewState.startX)
      const nh = Math.abs(drawNewState.currY - drawNewState.startY)

      ctx.globalAlpha = 0.25
      ctx.fillStyle   = BOX.active
      ctx.fillRect(nx, ny, nw, nh)

      ctx.globalAlpha = 1
      ctx.strokeStyle = BOX.active
      ctx.lineWidth   = 2
      ctx.setLineDash([4, 4])
      ctx.strokeRect(nx, ny, nw, nh)
      ctx.setLineDash([])
    }
  }, [localWords, imageWidth, imageHeight, hoveredWordId, corrections, drawNewState, zoomLevel])

  useEffect(() => { draw() }, [draw])

  // Left/Right arrows step through boxes while the image is focused.
  function handleKeyDown(e) {
    if (!localWords.length || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    const ids = localWords.map(w => w.id)
    const idx = ids.indexOf(hoveredWordId)
    const step = e.key === 'ArrowRight' ? 1 : -1
    onWordHover?.(idx < 0 ? ids[0] : ids[(idx + step + ids.length) % ids.length])
  }

  useEffect(() => {
    const obs = new ResizeObserver(() => draw())
    if (wrapRef.current) obs.observe(wrapRef.current)
    if (imgRef.current) obs.observe(imgRef.current)
    return () => obs.disconnect()
  }, [draw])

  function _hitTest(mx, my, cw, ch) {
    const sx = cw / imageWidth
    const sy = ch / imageHeight
    for (const word of [...localWords].reverse()) {
      if (
        mx >= word.x * sx && mx <= (word.x + word.w) * sx &&
        my >= word.y * sy && my <= (word.y + word.h) * sy
      ) return word.id
    }
    return null
  }

  function _hitEdge(mx, my, cw, ch) {
    if (hoveredWordId === null) return null
    const sx = cw / imageWidth
    const sy = ch / imageHeight
    const word = localWords.find(w => w.id === hoveredWordId)
    if (!word) return null
    
    const x = word.x * sx
    const y = word.y * sy
    const w = word.w * sx
    const h = word.h * sy
    const tol = 8
    
    if (my >= y - tol && my <= y + h + tol) {
      if (Math.abs(mx - x) <= tol) return 'left'
      if (Math.abs(mx - (x + w)) <= tol) return 'right'
    }
    
    if (mx >= x - tol && mx <= x + w + tol) {
      if (Math.abs(my - y) <= tol) return 'top'
      if (Math.abs(my - (y + h)) <= tol) return 'bottom'
    }
    return null
  }

  function handlePointerDown(e) {
    const canvas = canvasRef.current
    if (!canvas || !imageWidth) return
    const rect = canvas.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    
    if (isAddingBox) {
      setDrawNewState({ startX: mx, startY: my, currX: mx, currY: my })
      e.preventDefault()
      return
    }

    const edge = _hitEdge(mx, my, canvas.width, canvas.height)
    if (edge && hoveredWordId) {
      const word = localWords.find(w => w.id === hoveredWordId)
      if (word) {
        hasDraggedRef.current = false // reset flag
        setDragState({
          wordId: word.id,
          edge,
          startX: mx,
          startY: my,
          initialWord: { ...word }
        })
        e.preventDefault()
      }
    }
  }

  function handlePointerMove(e) {
    const canvas = canvasRef.current
    if (!canvas || !imageWidth) return
    const rect = canvas.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    
    // Handle manual box drawing
    if (drawNewState) {
      setDrawNewState(prev => ({ ...prev, currX: mx, currY: my }))
      return
    }

    // Handle box edge resizing
    if (dragState) {
      hasDraggedRef.current = true
      const { wordId, edge, startX, startY, initialWord } = dragState
      const scaleX = canvas.width  / imageWidth
      const scaleY = canvas.height / imageHeight

      const dxImg = (mx - startX) / scaleX
      const dyImg = (my - startY) / scaleY

      setLocalWords(prev => prev.map(w => {
        if (w.id !== wordId) return w
        let { x, y, w: width, h: height } = initialWord

        if (edge === 'left') {
          const newX = Math.min(x + dxImg, x + width - 10)
          const newW = width + (x - newX)
          x = newX
          width = newW
        } else if (edge === 'right') {
          width = Math.max(10, width + dxImg)
        } else if (edge === 'top') {
          const newY = Math.min(y + dyImg, y + height - 10)
          const newH = height + (y - newY)
          y = newY
          height = newH
        } else if (edge === 'bottom') {
          height = Math.max(10, height + dyImg)
        }

        return { ...w, x, y, w: width, h: height }
      }))
      return
    }

    // Normal hover & cursor update
    const edge = _hitEdge(mx, my, canvas.width, canvas.height)
    if (edge) {
      if (edge === 'left' || edge === 'right') canvas.style.cursor = 'ew-resize'
      else if (edge === 'top' || edge === 'bottom') canvas.style.cursor = 'ns-resize'
    } else {
      const hit = _hitTest(mx, my, canvas.width, canvas.height)
      canvas.style.cursor = isAddingBox ? 'crosshair' : (hit !== null ? 'pointer' : 'default')
      onWordHover(hit)
    }
  }

  function handlePointerUp() {
    if (drawNewState) {
      const canvas = canvasRef.current
      if (canvas && imageWidth && imageHeight) {
        const { startX, startY, currX, currY } = drawNewState
        const scaleX = canvas.width  / imageWidth
        const scaleY = canvas.height / imageHeight

        const x1 = Math.min(startX, currX) / scaleX
        const y1 = Math.min(startY, currY) / scaleY
        const w1 = Math.abs(currX - startX) / scaleX
        const h1 = Math.abs(currY - startY) / scaleY

        if (w1 > 5 && h1 > 5 && onAddBoxComplete) {
          onAddBoxComplete({ x: x1, y: y1, w: w1, h: h1 })
        }
      }
      setDrawNewState(null)
      return
    }

    if (dragState) {
      if (hasDraggedRef.current && onBoxesEdited) {
        onBoxesEdited(localWords)
      }
      setDragState(null)
    }
  }

  function handleClick(e) {
    if (isAddingBox || hasDraggedRef.current) {
      hasDraggedRef.current = false
      return
    }
    const canvas = canvasRef.current
    if (!canvas || !imageWidth) return
    const rect = canvas.getBoundingClientRect()
    const hit  = _hitTest(e.clientX - rect.left, e.clientY - rect.top, canvas.width, canvas.height)
    if (hit !== null) {
      onWordClick(hit, e.clientX, e.clientY)
    }
  }

  return (
    <div ref={wrapRef} className="image-stage" tabIndex={0} onKeyDown={handleKeyDown} aria-label="Inscription with marked characters">
      <div className="image-frame" style={{ transform: zoomLevel !== 1 ? `scale(${zoomLevel})` : 'none' }}>
        <img ref={imgRef} src={imageURL} alt="Tamil inscription" onLoad={draw} />
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            handlePointerUp()
            onWordHover(null)
          }}
          onClick={handleClick}
        />
      </div>
    </div>
  )
}
