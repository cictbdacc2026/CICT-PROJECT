import { useMemo } from 'react'
import * as THREE from 'three'
import { useGenerated, useSurface, gold } from './materials'
import { weathered } from './weathering'
import { useTowerGeometry } from './towerGeometry'

// The surfaces of the painted gopuram (paintedTower.js).
//  · paint: lime plaster (Poly Haven's rough plaster, its grain and its
//    peeled patches) under the paint each vertex of the tower carries;
//  · granite: the dressed blocks of the ground storey (the generated
//    'ashlar'), the pale grey-buff of the scan's.
// Over both lies the weathering (weathering.js): the dark streaks rain leaves
// under every ledge, the patches of lichen and, on the stucco, the paint
// bleached in patches by the sun.

/**
 * The tower's materials: granite with and without the vertex shading (the
 * plinth's mouldings have none), painted stucco, and the dark of its openings.
 */
export function usePaintedMaterials() {
  // (the granite's courses come out about 0.9 m high, its blocks one to two metres long)
  const ashlar = useGenerated('ashlar', [1 / 5.6, 1 / 5.6], { roughness: 0.84 })
  const plaster = useSurface('white_rough_plaster', [1 / 2.4, 1 / 2.4], { roughness: 0.9 })
  return useMemo(() => {
    const granite = (vertexColors) => {
      const m = ashlar.clone()
      m.color.setRGB(2.85, 2.7, 2.45)
      return weathered(m, { scale: [9.7, 12.3], strength: 0.5, tint: [0.48, 0.46, 0.43], contrast: 0.5, vertexColors })
    }
    const paint = plaster.clone()
    paint.color.setRGB(1.24, 1.22, 1.18)
    paint.normalScale = new THREE.Vector2(0.75, 0.75)
    return {
      stone: granite(true),
      plinth: granite(false),
      stucco: weathered(paint, { scale: [8.3, 10.9], strength: 0.5, tint: [0.36, 0.33, 0.3], contrast: 0.62, fade: 0.45, vertexColors: true }),
      dark: new THREE.MeshStandardMaterial({ color: '#130e0b', roughness: 1, envMapIntensity: 0.15 }),
    }
  }, [ashlar, plaster])
}

/** The tower above the plinth (paintedTower.js). detail 2 at the gate; 1 (no small ornament) far off. */
export default function PaintedTower({ detail = 2, door, materials }) {
  const geo = useTowerGeometry('painted', detail, door)
  return (
    <group>
      <mesh geometry={geo.stone} material={materials.stone} />
      <mesh geometry={geo.stucco} material={materials.stucco} />
      <mesh geometry={geo.dark} material={materials.dark} />
      <mesh geometry={geo.gold} material={gold} />
    </group>
  )
}
