import * as THREE from 'three';
import { CYRENE_TECHNIQUE_TEXTURES, CYRENE_WAIST_ASSETS } from '../resources/runtime-assets.js';
import { createWaistMaterial } from './cyrene-waist-material.js';

const textures = {
  ...CYRENE_TECHNIQUE_TEXTURES,
  effect: CYRENE_WAIST_ASSETS.effect,
  ramp: CYRENE_WAIST_ASSETS.ramp,
};

// 4.6.0: Deco_D slot 2 (Effect_03) and CharacterVeil slot 0 (Effect_04).
const HALO_SOURCE_BLOOM = 0.35;
const VEIL_SOURCE_BLOOM = 0.05;
// Web calibration shared with the laurel's selective bloom and bright core.
const BLOOM_WEB_GAIN = 3;
const HALO_BRIGHT_CORE = 1.15;
// Extra Web gain for the translucent head veil only. Keep the atlas coverage,
// beauty color, halo and independent sequins unchanged.
const VEIL_EMISSION = VEIL_SOURCE_BLOOM * BLOOM_WEB_GAIN * 3;

function applyHaloRim(shader) {
  // LightMap alpha on the ring is 79–80. Use the Deco_D table's slot-2
  // lavender rim as a Web approximation. Keep its near-white atlas at the
  // center of each surface, including the frontal arcs.
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying float vHaloEdge;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      #if defined(USE_SKINNING) || defined(USE_ENVMAP)
        vec3 haloNormal = normalize(transformedNormal);
      #else
        vec3 haloNormal = normalize(normalMatrix * normal);
      #endif
      vec3 haloView = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-mvPosition.xyz);
      float grazing = 1.0 - clamp(abs(dot(haloNormal, haloView)), 0.0, 1.0);
      vHaloEdge = grazing * grazing;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying float vHaloEdge;
      uniform float uEmissionPass;
      uniform float uHaloEmission;
      uniform float uHaloBrightCore;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (uEmissionPass > 0.5) {
        diffuseColor.rgb *= uHaloEmission;
      } else {
        diffuseColor.rgb *= uHaloBrightCore * mix(vec3(1.0), vec3(0.37280, 0.24683, 0.52979), 0.22 * vHaloEdge);
      }`);
}

function applyVeilBloom(shader) {
  // NormalBlending weights the linear radiance by atlas alpha once, including folds.
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform float uEmissionPass;
      uniform float uVeilEmission;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (uEmissionPass > 0.5) diffuseColor.rgb *= uVeilEmission;`);
}

/**
 * @param {{baseUrl: string | URL, signal: AbortSignal,
 *   beforeMaterials: (signal: AbortSignal) => Promise<void>,
 *   fetchBytes: (url: URL, signal: AbortSignal, sha256: string) => Promise<ArrayBuffer>,
 *   decodeBitmap?: typeof createImageBitmap}} options
 */
export async function createCyreneTechniqueMaterials({ baseUrl, signal, beforeMaterials, fetchBytes, decodeBitmap = createImageBitmap }) {
  const directory = new URL(baseUrl, globalThis.document?.baseURI);
  if (!directory.pathname.endsWith('/')) directory.pathname += '/';
  const failed = new AbortController();
  const batch = AbortSignal.any([signal, failed.signal]);
  const bitmaps = new Map();
  const resources = [];
  function dispose() {
    for (const resource of resources.splice(0)) resource.dispose();
    for (const bitmap of bitmaps.values()) bitmap.close();
    bitmaps.clear();
  }
  async function decode([key, { file, url, sha256 }]) {
    const bytes = await fetchBytes(new URL(file ?? url, directory), batch, sha256);
    batch.throwIfAborted();
    const bitmap = await decodeBitmap(new Blob([bytes], { type: 'image/png' }), {
      imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    });
    // In-flight bitmap decoding cannot be aborted. Its result still belongs to
    // this batch even if a sibling failed or the form was removed meanwhile.
    if (batch.aborted) {
      bitmap.close();
      batch.throwIfAborted();
    }
    bitmaps.set(key, bitmap);
  }
  function makeTexture(key, colorSpace) {
    const texture = new THREE.Texture(bitmaps.get(key));
    resources.push(texture);
    texture.name = textures[key].file ?? textures[key].url;
    texture.colorSpace = colorSpace;
    texture.flipY = false;
    texture.needsUpdate = true;
    return texture;
  }
  batch.addEventListener('abort', dispose, { once: true });
  try {
    batch.throwIfAborted();
    await Promise.all(Object.entries(textures).map(decode));
    await beforeMaterials(batch);
    batch.throwIfAborted();

    const haloMap = makeTexture('deco', THREE.SRGBColorSpace);
    haloMap.name = 'Avatar_Cyrene_00_Deco_Color_A (UV0)';
    // The ring's UV island starts in the third horizontal tile.
    haloMap.wrapS = haloMap.wrapT = THREE.RepeatWrapping;
    const veilMap = haloMap.clone();
    resources.push(veilMap);
    veilMap.name = 'Avatar_Cyrene_00_Deco_Color_A (UV1)';
    veilMap.channel = 1;
    const waist = createWaistMaterial({
      map: veilMap, effect: makeTexture('effect', THREE.NoColorSpace), ramp: makeTexture('ramp', THREE.NoColorSpace),
    });
    resources.push(waist.material);
    const sequinTextures = {
      atlas: makeTexture('atlas', THREE.NoColorSpace),
      colorRandom: makeTexture('colorRandom', THREE.SRGBColorSpace),
      colorOverLifetime: makeTexture('colorOverLifetime', THREE.SRGBColorSpace),
      scaleOverLifetime: makeTexture('scaleOverLifetime', THREE.NoColorSpace),
    };
    for (const texture of Object.values(sequinTextures)) {
      texture.minFilter = texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
    }

    const halo = new THREE.MeshBasicMaterial({
      name: 'Cyrene_00_Mat_Deco_D', map: haloMap, alphaTest: 0.021, side: THREE.DoubleSide,
    });
    resources.push(halo);
    halo.defines = { CYRENE_TECHNIQUE: 1 };
    const uEmissionPass = { value: 0 };
    const uHaloEmission = { value: HALO_SOURCE_BLOOM * BLOOM_WEB_GAIN };
    const uHaloBrightCore = { value: HALO_BRIGHT_CORE };
    const uVeilEmission = { value: VEIL_EMISSION };
    halo.customProgramCacheKey = () => 'cyrene-technique-halo';
    halo.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { uEmissionPass, uHaloEmission, uHaloBrightCore });
      applyHaloRim(shader);
    };
    // Fractional atlas coverage approximates the original dithered transparency.
    const veil = new THREE.MeshBasicMaterial({
      name: 'Eff_Avatar_Cyrene_00_Deco_Effect_02', map: veilMap, alphaTest: 0.021,
      side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
    });
    resources.push(veil);
    veil.defines = { CYRENE_TECHNIQUE: 1 };
    veil.customProgramCacheKey = () => 'cyrene-technique-veil';
    veil.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { uEmissionPass, uVeilEmission });
      applyVeilBloom(shader);
    };
    function setRenderState(pass, emissionEnabled = true) {
      waist.setRenderPass(pass, emissionEnabled);
      uEmissionPass.value = pass === 'emission' ? 1 : 0;
      uHaloEmission.value = emissionEnabled ? HALO_SOURCE_BLOOM * BLOOM_WEB_GAIN : 0;
      uHaloBrightCore.value = emissionEnabled ? HALO_BRIGHT_CORE : 1;
      uVeilEmission.value = emissionEnabled ? VEIL_EMISSION : 0;
    }
    return { halo, veil, waist, sequinTextures, setRenderState, dispose };
  } catch (error) {
    failed.abort(error);
    throw error;
  } finally {
    batch.removeEventListener('abort', dispose);
  }
}
