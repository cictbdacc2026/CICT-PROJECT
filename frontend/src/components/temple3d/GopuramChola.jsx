import { useMemo } from 'react'
import * as THREE from 'three'
import { useGenerated, useSurface, gold } from './materials'
import { weathered } from './weathering'
import { useTowerGeometry } from './towerGeometry'

// The surfaces of the Chola gopuram (cholaTower.js).
//  · granite: the dressed blocks laid in courses (the generated 'ashlar'),
//    lightened and warmed to the pale buff granite of Thanjavur;
//  · stucco: lime plaster (Poly Haven's rough plaster, its peeled patches
//    and all) tinted the weathered red ochre of the brick tiers above.
// Over both lies the weathering (weathering.js): the dark streaks rain
// leaves under every ledge, and the patches of lichen.

/**
 * The tower's materials: granite with and without the vertex shading (the
 * plinth's mouldings have none), stucco, and the dark of its openings.
 */
export function useCholaMaterials() {
  // (the granite's courses come out about 0.9 m high, its blocks one to two metres long)
  const ashlar = useGenerated('ashlar', [1 / 5.6, 1 / 5.6], { roughness: 0.84 })
  const plaster = useSurface('white_rough_plaster', [1 / 2.4, 1 / 2.4], { roughness: 0.94 })
  return useMemo(() => {
    const granite = (vertexColors) => {
      const m = ashlar.clone()
      m.color.setRGB(2.85, 2.42, 1.86)
      return weathered(m, { scale: [9.7, 12.3], strength: 0.5, tint: [0.5, 0.47, 0.42], contrast: 0.5, vertexColors })
    }
    const stucco = plaster.clone()
    stucco.color.setRGB(0.68, 0.3, 0.16)
    stucco.normalScale = new THREE.Vector2(0.9, 0.9)
    return {
      stone: granite(true),
      plinth: granite(false),
      stucco: weathered(stucco, { scale: [8.3, 10.9], strength: 0.9, tint: [0.3, 0.27, 0.24], contrast: 0.5, vertexColors: true }),
      dark: new THREE.MeshStandardMaterial({ color: '#130e0b', roughness: 1, envMapIntensity: 0.15 }),
    }
  }, [ashlar, plaster])
}

/** The tower above the plinth (cholaTower.js). detail 2 at the gate; 1 (no small ornament) far off. */
export default function CholaTower({ detail = 2, door, materials }) {
  const geo = useTowerGeometry('chola', detail, door)
  return (
    <group>
      <mesh geometry={geo.stone} material={materials.stone} />
      <mesh geometry={geo.stucco} material={materials.stucco} />
      <mesh geometry={geo.dark} material={materials.dark} />
      <mesh geometry={geo.gold} material={gold} />
    </group>
  )
}
