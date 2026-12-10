// Downloads CC0 Poly Haven models (glTF + textures) into a raw folder.
// Usage: node scripts/fetch-polyhaven.mjs <outDir> <res> <assetId...>
import fs from 'node:fs/promises'
import path from 'node:path'

const [outDir, res, ...ids] = process.argv.slice(2)
for (const id of ids) {
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json()
  const g = files.gltf?.[res]?.gltf
  if (!g) { console.log('no glTF for', id); continue }
  const dir = path.join(outDir, id)
  await fs.mkdir(dir, { recursive: true })
  const save = async (url, rel) => {
    const target = path.join(dir, rel)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, Buffer.from(await (await fetch(url)).arrayBuffer()))
  }
  await save(g.url, `${id}.gltf`)
  for (const [rel, info] of Object.entries(g.include || {})) await save(info.url, rel)
  console.log('saved', id)
}
