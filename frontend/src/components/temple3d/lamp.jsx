import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { makeCanvas, canvasTexture } from './canvasArt'

// Oil lamps: the flame sprite, its flicker, and the brass kuthuvilakku.

// A lamp flame: white at the wick, gold, then orange at the tip.
let flameTex = null
function flameTexture() {
  if (flameTex) return flameTex
  const c = makeCanvas(64, 128), g = c.getContext('2d')
  g.translate(32, 92); g.scale(1, 2.1)
  const grad = g.createRadialGradient(0, 0, 0, 0, -6, 30)
  grad.addColorStop(0, 'rgba(255,255,240,1)'); grad.addColorStop(0.25, 'rgba(255,226,140,0.95)')
  grad.addColorStop(0.6, 'rgba(255,150,40,0.55)'); grad.addColorStop(1, 'rgba(255,110,20,0)')
  g.fillStyle = grad
  g.beginPath(); g.arc(0, -6, 30, 0, Math.PI * 2); g.fill()
  flameTex = canvasTexture(c)
  return flameTex
}
export const flameMat = () => new THREE.SpriteMaterial({ map: flameTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })

// three incommensurate waves: a flame that never repeats visibly
export const flicker = (t, k) => 0.5 * Math.sin(t * 7.3 + k * 1.7) + 0.3 * Math.sin(t * 13.1 + k * 4.1) + 0.2 * Math.sin(t * 2.9 + k)

export const lampBrass = new THREE.MeshStandardMaterial({ color: '#b98a3a', metalness: 0.92, roughness: 0.3, envMapIntensity: 1.2 })
// brass left in the open hall for years: darker, duller, a little patinated
export const agedBrass = new THREE.MeshStandardMaterial({ color: '#8a6a36', metalness: 0.78, roughness: 0.5, envMapIntensity: 0.45 })

// The kuthuvilakku: a tall brass standing lamp, domed foot, a stem with two
// knops, an oil bowl with five wicks, and a spire. Profile in metres.
const LAMP_PROFILE = [
  [0, 0], [0.19, 0], [0.2, 0.015], [0.185, 0.035], [0.15, 0.06], [0.1, 0.1], [0.07, 0.14], [0.05, 0.19],
  [0.032, 0.24], [0.03, 0.36], [0.05, 0.38], [0.05, 0.4], [0.03, 0.42],
  [0.026, 0.7], [0.046, 0.72], [0.046, 0.745], [0.026, 0.765],
  [0.024, 1.02], [0.04, 1.04], [0.065, 1.07], [0.115, 1.11], [0.16, 1.135], [0.176, 1.15], [0.17, 1.162], [0.15, 1.156],
  [0.035, 1.15], [0.022, 1.18], [0.022, 1.3], [0.042, 1.32], [0.022, 1.345], [0.02, 1.42], [0.036, 1.45], [0.03, 1.5], [0.012, 1.54], [0, 1.56],
]
const lampGeo = new THREE.LatheGeometry(LAMP_PROFILE.map(([x, y]) => new THREE.Vector2(x, y)), 32)

const ALWAYS = { o: 1 }

/**
 * A standing lamp with five flames and a warm light. `level.o` (0–1, read
 * every frame) dims the light, e.g. while doors are shut; `power` is its
 * full intensity and `reach` its distance.
 */
export function StandingLamp({ position, rotation, k, level = ALWAYS, power = 5.2, reach = 7, scale = 1, material = lampBrass }) {
  const light = useRef(), flames = useRef([])
  const mats = useMemo(() => Array.from({ length: 5 }, flameMat), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    light.current.intensity = power * level.o * (1 + 0.1 * flicker(t, k))
    flames.current.forEach((f, i) => {
      if (!f) return
      const s = 1 + 0.12 * flicker(t * 1.3, k * 5 + i)
      f.scale.set(0.05 * (2 - s), 0.11 * s, 1)
    })
  })
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={lampGeo} material={material} />
      {mats.map((m, i) => {
        const a = (i / 5) * Math.PI * 2 + 0.3
        return <sprite key={i} ref={el => { flames.current[i] = el }} material={m} position={[Math.cos(a) * 0.162, 1.215, Math.sin(a) * 0.162]} scale={[0.05, 0.11, 1]} />
      })}
      <pointLight ref={light} position={[0, 1.32, 0.05]} color="#ffb366" distance={reach} decay={1.5} intensity={power} />
    </group>
  )
}
