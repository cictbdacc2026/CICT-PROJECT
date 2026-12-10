// Downloads CC0 Poly Haven textures (1K diffuse + OpenGL normal) and stores
// them as public/textures/<id>_diff.webp and <id>_nor.webp.
// Usage: node scripts/fetch-polyhaven-textures.mjs <id...>
import sharp from 'sharp'

for (const id of process.argv.slice(2)) {
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json()
  for (const [key, suffix] of [['Diffuse', 'diff'], ['nor_gl', 'nor']]) {
    const url = files[key]?.['1k']?.jpg?.url
    if (!url) { console.log('missing', id, key); continue }
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer())
    const out = `public/textures/${id}_${suffix}.webp`
    const info = await sharp(buf).webp({ quality: suffix === 'nor' ? 70 : 74, effort: 6 }).toFile(out)
    console.log(out, (info.size / 1024).toFixed(0) + 'KB')
  }
}
