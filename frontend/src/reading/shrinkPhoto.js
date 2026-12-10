// Phone cameras make photographs of 12 to 50 megapixels, 3 to 12 MB each. The
// reading service never looks at more than 2,000 pixels across (line_finder.py
// and segmentation.py scale down to that), so a large photograph is made
// smaller here, on the device, before anything is sent: a fraction of the
// upload on mobile data, and of the memory the page holds for it. It is drawn
// upright as it is made smaller (the camera's orientation tag), so what is read
// is what is shown. A photograph that is already small is sent as it is.
const MAX_SIDE = 2560
const QUALITY = 0.9
const SMALL_ENOUGH = 1.5 * 1024 * 1024

export async function shrinkPhoto(file) {
  if (!file?.type?.startsWith('image/') || typeof document === 'undefined') return file
  let url = null
  try {
    url = URL.createObjectURL(file)
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const w = img.naturalWidth, h = img.naturalHeight
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
    if (!w || !h || (scale === 1 && file.size <= SMALL_ENOUGH)) return file
    const c = document.createElement('canvas')
    c.width = Math.round(w * scale)
    c.height = Math.round(h * scale)
    const g = c.getContext('2d')
    g.fillStyle = '#fff' // under any transparency, as a JPEG has none
    g.fillRect(0, 0, c.width, c.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise(resolve => c.toBlob(resolve, 'image/jpeg', QUALITY))
    c.width = c.height = 0 // give the canvas's memory back at once
    if (!blob || blob.size >= file.size) return file
    const name = `${file.name.replace(/\.[^.]*$/, '') || 'photo'}.jpg`
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified })
  } catch {
    return file // a format this browser cannot draw goes as it is
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
}
