import * as THREE from 'three'

// The weathering laid over the code-built gopurams' surfaces (GopuramChola.jsx,
// GopuramPainted.jsx): a map made here of the dark streaks rain leaves under
// every ledge and the patches of lichen, at a scale that never lines up with
// the surfaces' own textures, so nothing is seen to repeat; and, on painted
// stucco, the paint bleached in patches.

const N = 256
let seed = 20231
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647

/** Value noise, N × N, tiling at its edges: octaves [[frequency, amplitude], …]. */
function noise(octaves) {
  const field = new Float32Array(N * N)
  for (const [f, amp] of octaves) {
    const L = Float32Array.from({ length: f * f }, rnd)
    for (let j = 0; j < N; j++) {
      const y = (j / N) * f, yi = Math.floor(y), yf = y - yi, v = yf * yf * (3 - 2 * yf)
      const y0 = (yi % f) * f, y1 = ((yi + 1) % f) * f
      for (let i = 0; i < N; i++) {
        const x = (i / N) * f, xi = Math.floor(x), xf = x - xi, u = xf * xf * (3 - 2 * xf)
        const x0 = xi % f, x1 = (xi + 1) % f
        const a = L[y0 + x0], b = L[y0 + x1], c = L[y1 + x0], d = L[y1 + x1]
        field[j * N + i] += amp * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v)
      }
    }
  }
  return field
}

// The map's red channel: the grime (1 clean, 0 dirtiest); its green: where
// the paint is bleached, in broad patches of their own.
let grime = null
function grimeMap() {
  if (grime) return grime
  seed = 20231
  const field = noise([[4, 0.5], [8, 0.26], [16, 0.15], [32, 0.09]])
  const sun = noise([[2, 0.55], [4, 0.3], [8, 0.15]])
  // rain runs down from the dark spots (the texture's rows go up the wall),
  // twice round so the streaks tile too
  const streak = new Float32Array(N * N)
  for (let i = 0; i < N; i++) {
    let run = 0
    for (let pass = 0; pass < 2; pass++) {
      for (let j = N - 1; j >= 0; j--) {
        run = Math.max(Math.max(0, 0.5 - field[j * N + i]) * 2.2, run * 0.972)
        if (pass) streak[j * N + i] = run
      }
    }
  }
  const data = new Uint8Array(N * N * 2)
  for (let k = 0; k < N * N; k++) {
    const patch = Math.max(0, 0.46 - field[k]) * 1.6
    data[2 * k] = Math.round(255 * Math.min(1, Math.max(0, 1 - 0.75 * streak[k] - patch)))
    data[2 * k + 1] = Math.round(255 * Math.min(1, Math.max(0, sun[k])))
  }
  grime = new THREE.DataTexture(data, N, N, THREE.RGFormat)
  grime.wrapS = grime.wrapT = THREE.RepeatWrapping
  grime.magFilter = THREE.LinearFilter
  grime.minFilter = THREE.LinearMipmapLinearFilter
  grime.generateMipmaps = true
  grime.needsUpdate = true
  return grime
}

/**
 * Lays the weathering over a material: the map, sampled twice at scales that
 * never coincide (metres of surface per repeat: `scale`), darkens the
 * surface towards `tint` by up to `strength`. `contrast` (0 to 1) softens the
 * stone's own texture towards its average colour (read from the map's
 * smallest mipmap): the dressed granite's joints are fine, not dark grooves.
 * `fade` (0 to 1): on painted stucco, the paint is bleached in broad patches
 * (the map's second channel) to a chalky pale of its colour.
 */
export function weathered(material, { scale, strength, tint, contrast = 1, fade = 0, vertexColors }) {
  material.vertexColors = vertexColors
  material.shadowSide = THREE.FrontSide // (the tower's parts are open at their backs)
  const uniforms = {
    grimeMap: { value: grimeMap() },
    grimeScale: { value: new THREE.Vector2(1 / scale[0], 1 / scale[1]) },
    grimeStrength: { value: strength },
    grimeTint: { value: new THREE.Color().setRGB(...tint) },
    mapContrast: { value: contrast },
    paintFade: { value: fade },
  }
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 grimeScale;\nvarying vec2 vGrime;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvGrime = uv * grimeScale;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D grimeMap;\nuniform float grimeStrength;\nuniform float mapContrast;\nuniform float paintFade;\nuniform vec3 grimeTint;\nvarying vec2 vGrime;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
          diffuseColor.rgb = mix(diffuse * textureLod(map, vMapUv, 12.0).rgb, diffuseColor.rgb, mapContrast);
        #endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 grimeAS = texture2D(grimeMap, vGrime).rg;
        float bleach = paintFade * smoothstep(0.5, 0.72, grimeAS.g);
        float paintL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(paintL) * vec3(1.32, 1.27, 1.18), 0.75), bleach);
        float grimeA = grimeAS.r;
        float grimeB = texture2D(grimeMap, vGrime * 2.37 + vec2(0.31, 0.57)).r;
        float clean = mix(1.0, grimeA * mix(1.0, grimeB, 0.4), grimeStrength);
        diffuseColor.rgb *= mix(grimeTint, vec3(1.0), clean);`)
  }
  material.customProgramCacheKey = () => `tirs-weathered-${vertexColors ? 1 : 0}`  // (the uniforms' values are not in the program)
  return material
}
