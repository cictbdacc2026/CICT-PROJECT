// Removes metal/roughness textures (the scene draws these models matte) and
// optionally caps texture size. Usage: node scripts/strip-maps.mjs <in.glb> <out.glb> [maxSize]
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { prune, textureCompress } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const [input, output, max] = process.argv.slice(2)
await MeshoptDecoder.ready; await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
for (const m of doc.getRoot().listMaterials()) {
  m.setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(0.85)
  m.getExtension('KHR_materials_specular')?.dispose()
}
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 74, ...(max ? { resize: [Number(max), Number(max)] } : {}) }))
await io.write(output, doc)
