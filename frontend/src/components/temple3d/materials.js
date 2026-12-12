import { useMemo } from 'react'
import * as THREE from 'three'
import { useTexture } from '@react-three/drei'
import { LIGHT_ASSETS, aniso } from './device'

// CC0 surfaces from Poly Haven, stored in public/textures (diffuse + normal).
// Light devices get half-size maps (_s).
const base = import.meta.env.BASE_URL

export function useSurface(name, repeat = [1, 1], params = {}) {
  const s = LIGHT_ASSETS ? '_s' : ''
  const tex = useTexture({
    map: `${base}textures/${name}_diff${s}.webp`,
    normalMap: `${base}textures/${name}_nor${s}.webp`,
  })
  const key = JSON.stringify([name, repeat, params])
  return useMemo(() => {
    const map = tex.map.clone()
    const normalMap = tex.normalMap.clone()
    for (const t of [map, normalMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(repeat[0], repeat[1])
      t.anisotropy = aniso(4)
      t.needsUpdate = true
    }
    map.colorSpace = THREE.SRGBColorSpace
    return new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.92, metalness: 0, ...params })
    // useTexture hands back a new object on every render (its textures are
    // cached), so the memo follows the textures themselves: otherwise each
    // re-render of the scene would build, and leak, a new material.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex.map, tex.normalMap, key])
}

// Surfaces generated for this scene (tileable; colour, normal and for some a
// roughness map): aged teak, fine granite, dressed granite blocks in courses,
// worn floor slabs, and the weathered sandstone blocks of the enclosure wall.
// Teak and granite tiles are a metre square, the others four metres. Light
// devices get half-size maps.
const GENERATED = { teak: 1, granite: 1, ashlar: 4, slabs: 4, sandstone: 4 }
const HAS_ROUGH = { teak: true, slabs: true }
export function useGenerated(name, repeat = [1, 1], params = {}) {
  const s = LIGHT_ASSETS ? '_s' : ''
  const tex = useTexture({
    map: `${base}textures/${name}_diff${s}.webp`,
    normalMap: `${base}textures/${name}_nor${s}.webp`,
    ...(HAS_ROUGH[name] ? { roughnessMap: `${base}textures/${name}_rough.webp` } : {}),
  })
  const key = JSON.stringify([name, repeat, params])
  return useMemo(() => {
    const maps = {}
    for (const k of Object.keys(tex)) {
      const t = tex[k].clone()
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(repeat[0], repeat[1])
      t.anisotropy = aniso(8)
      t.needsUpdate = true
      maps[k] = t
    }
    maps.map.colorSpace = THREE.SRGBColorSpace
    return new THREE.MeshStandardMaterial({
      ...maps, roughness: maps.roughnessMap ? 1 : 0.8, metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 0.55, ...params,
    })
    // (memo on the textures, not on useTexture's object: see useSurface)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex.map, tex.normalMap, tex.roughnessMap, key])
}
/** `repeat` in metres: how many metres of surface the material spans. */
export const tileRepeat = (name, w, h) => [w / GENERATED[name], h / GENERATED[name]]
export const useTeak = (repeat = [1, 1], params = {}) => useGenerated('teak', repeat, params)

export const brass = new THREE.MeshStandardMaterial({ color: '#c8922e', metalness: 1, roughness: 0.3, envMapIntensity: 1.2 })
export const gold = new THREE.MeshStandardMaterial({ color: '#d9a640', metalness: 1, roughness: 0.25, envMapIntensity: 1.3 })
export const darkVoid = new THREE.MeshStandardMaterial({ color: '#1b1410', roughness: 1 })
