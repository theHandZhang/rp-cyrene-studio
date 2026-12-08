import { blushPrimitive, cheekInkGLSL } from './companion-cheeks.js';

// Only called after authenticating the GLB and its PMX sidecar. Mem's raised
// cheek patches, mirrored face UVs and expression sprites are separate meshes.
export function memBlushBinding(bindings = []) {
  const fur = { texture: '迷迷.png', index: 0, size: 2048 };
  const cheeks = blushPrimitive(bindings, { ...fur, slot: 0, name: '腮红', role: 'effect', vertices: 258, triangles: 484 });
  const face = blushPrimitive(bindings, { ...fur, slot: 3, name: '颜', role: 'face', vertices: 1149, triangles: 2032 });
  const sprites = blushPrimitive(bindings, { slot: 19, name: 'biaoq', role: 'effect', vertices: 1266, triangles: 1774,
    texture: 'bq.png', index: 5, size: 512, mode: 'MASK' });
  if (!face || !cheeks || !sprites || face.sourceMaterial.map !== cheeks.sourceMaterial.map
    || sprites.mesh.morphTargetDictionary?.['脸红'] !== 52 || sprites.sourceMaterial.alphaTest !== .5) return null;
  return { mesh: face.mesh, cheeks: cheeks.mesh, map: sprites.sourceMaterial.map, glsl: memFaceBlushGLSL, tint: 'memFaceBlush' };
}

export const memFaceBlushGLSL = cheekInkGLSL + /* glsl */`
  uniform sampler2D uMemBlushMap;

  // The native 脸红 sprite is solid coral. Soften its alpha at a fixed mip,
  // staying inside its own tile and away from the star and tear sprites.
  float memCheekAlpha(vec2 pixel) {
    return textureLod(uMemBlushMap, clamp(pixel, vec2(284., 4.), vec2(356., 52.)) / 512., 3.0).a;
  }

  vec3 memFaceBlush(vec3 color, vec2 uv) {
    // Both halves use the same face island. Keep the upper fade below the
    // deepest eyelid UV (.19057), and the outer fade inside the pink fur.
    vec2 p = uv - vec2(.069, .203);
    vec2 q = vec2(p.x, p.y + .075 * p.x) / vec2(.026, .014);
    vec2 sampleAt = vec2(321., 22.) + q * vec2(24., 13.);
    float alpha = .25 * (memCheekAlpha(sampleAt + vec2(-12., -6.))
                       + memCheekAlpha(sampleAt + vec2( 12., -6.))
                       + memCheekAlpha(sampleAt + vec2(-12.,  6.))
                       + memCheekAlpha(sampleAt + vec2( 12.,  6.)));
    float guard = smoothstep(.191, .200, uv.y) * (1.0 - smoothstep(.214, .229, uv.y))
                * smoothstep(.025, .044, uv.x) * (1.0 - smoothstep(.085, .102, uv.x));
    float halo = .68 * exp(-.86 * dot(q, q)) * mix(.65, 1.0, alpha) * guard;

    float ink = cheekStroke(p - vec2(-.0072,  .0004), .0024, .62, .00044)
              + cheekStroke(p - vec2(-.0024,  .0003), .0032, .58, .00052)
              + cheekStroke(p - vec2( .0024, -.0001), .0030, .60, .00048)
              + cheekStroke(p - vec2( .0072, -.0005), .0022, .53, .00040);
    ink += cheekDot(p - vec2(.0125, -.0030), .00105);
    float detail = smoothstep(.08, .68, uCheekWeight) * min(ink, 1.0);
    // Transfer the resting pink into the soft field as the opaque patches
    // fade, otherwise the first quarter of the slider makes Mem paler.
    float resting = .33 * exp(-1.5 * dot(q, q)) * guard * smoothstep(0.0, .105, uCheekWeight);
    float factor = mix(resting, mix(halo, .90, detail), uCheekWeight);
    return mix(color, vec3(1.0, .105, .175), factor);
  }
`;
