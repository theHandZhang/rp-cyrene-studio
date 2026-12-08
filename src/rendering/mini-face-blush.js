import { blushPrimitive, cheekInkGLSL } from './companion-cheeks.js';

// The pinned GLB has separate accessors for 颜 and 颜+.
// Compare the *loaded* buffers once, before any materials are replaced.
function sameAttribute(a, b, count, size) {
  return a?.isBufferAttribute && b?.isBufferAttribute && a.count === count && b.count === count
    && a.itemSize === size && b.itemSize === size && !a.normalized && !b.normalized
    && a.array.every((value, i) => value === b.array[i]);
}

/** Called only for the pinned mini model + PMX sidecar. No dependency on neck or eye bindings. */
export function miniBlushBinding(bindings = []) {
  const shape = { vertices: 1405, triangles: 2482, size: 1024 };
  const face = blushPrimitive(bindings, { ...shape, slot: 0, name: '颜', role: 'face', texture: '颜.png', index: 0 });
  const overlay = blushPrimitive(bindings, { ...shape, slot: 1, name: '颜+', role: 'effect', texture: '颜赤.tga', index: 2, mode: 'BLEND' });
  if (!face || !overlay || !face.record.indicesSha256 || face.record.indicesSha256 !== overlay.record.indicesSha256) return null;
  const a = face.mesh.geometry, b = overlay.mesh.geometry;
  if (!sameAttribute(a.attributes.position, b.attributes.position, 1405, 3)
    || !sameAttribute(a.attributes.uv, b.attributes.uv, 1405, 2)
    || !sameAttribute(a.index, b.index, 2482 * 3, 1)) return null;
  return { mesh: face.mesh, map: overlay.sourceMaterial.map, glsl: miniFaceBlushGLSL, tint: 'miniFaceBlush' };
}

export const miniFaceBlushGLSL = cheekInkGLSL + /* glsl */`
  uniform sampler2D uMiniBlushMap;

  vec3 miniFaceBlush(vec3 color, vec2 uv) {
    // Average around the painted midpoint (.5175). Lift the outer cheek and
    // compress the vertical falloff between the lash and lip UV boundaries.
    float x = uv.x - .5;
    float lift = smoothstep(.07, .21, abs(x));
    float y = .540 + (uv.y - .538 + .010 * lift) * 1.50;
    float a = .5 * (texture2D(uMiniBlushMap, vec2(.5175 + x, y)).a
                  + texture2D(uMiniBlushMap, vec2(.5175 - x, y)).a);
    float cheek = smoothstep(.048, .132, abs(x));
    float guard = smoothstep(.508, .540 - .012 * lift, uv.y) * (1.0 - smoothstep(.578, .614, uv.y));
    float halo = .55 * smoothstep(0.0, .865, a) * mix(.40, 1.0, cheek) * guard;

    // Compensate for opposite UV shear so both groups lean the same way.
    vec2 p = vec2(abs(x), uv.y);
    float lean = x < 0.0 ? -.42 : .82;
    float ink = cheekStroke(p - vec2(.125, .536), .0063, lean + .04, .0010)
              + cheekStroke(p - vec2(.135, .537), .0087, lean, .0012)
              + cheekStroke(p - vec2(.145, .537), .0080, lean - .03, .0011)
              + cheekStroke(p - vec2(.155, .536), .0058, lean + .02, .0009);
    ink += cheekDot(p - vec2(.168, .531), .0025);
    float detail = smoothstep(.08, .68, uCheekWeight) * min(ink, 1.0);
    // Gain follows the .55 soft cap. Only the fine ink can reach .88.
    float factor = mix(1.25 * halo, .88, detail) * uCheekWeight;
    return mix(color, vec3(1.0, .10, .18), factor);
  }
`;
