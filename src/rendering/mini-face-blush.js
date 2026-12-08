import * as THREE from 'three';

// The pinned GLB has separate accessors for 颜 and 颜+.
// Compare the *loaded* buffers once, before any materials are replaced.
function sameAttribute(a, b, count, size) {
  return a?.isBufferAttribute && b?.isBufferAttribute && a.count === count && b.count === count
    && a.itemSize === size && b.itemSize === size && !a.normalized && !b.normalized
    && a.array.every((value, i) => value === b.array[i]);
}

/** Called only for the pinned mini model + PMX sidecar. No dependency on neck or eye bindings. */
export function miniBlushBinding(bindings = []) {
  function find(slot, name, role, texture, transparent) {
    const rows = bindings.filter(({ record }) => record.mesh === 0 && record.primitive === slot);
    if (rows.length !== 1) return null;
    const { mesh, record, sourceMaterial: material } = rows[0], map = material?.map;
    const alpha = transparent ? 0 : 1;
    if (record.material !== slot || record.materialName !== name || record.role !== role
      || record.vertexCount !== 1405 || record.triangleCount !== 2482
      || record.sourceTextureName !== texture || record.sourceTextureIndex !== (transparent ? 2 : 0) || record.sourceAlpha !== alpha
      || record.alphaMode !== (transparent ? 'BLEND' : 'OPAQUE')
      || !mesh?.isSkinnedMesh || mesh.material !== material || material?.name !== name
      || material.transparent !== transparent || material.opacity !== alpha
      || !map?.isTexture || map.name !== texture || map.flipY !== false || map.colorSpace !== THREE.SRGBColorSpace
      || map.image?.width !== 1024 || map.image.height !== 1024 || map.channel !== 0
      || map.offset?.x !== 0 || map.offset.y !== 0 || map.repeat?.x !== 1 || map.repeat.y !== 1 || map.rotation !== 0) return null;
    return rows[0];
  }
  const face = find(0, '颜', 'face', '颜.png', false);
  const overlay = find(1, '颜+', 'effect', '颜赤.tga', true);
  if (!face || !overlay || !face.record.indicesSha256 || face.record.indicesSha256 !== overlay.record.indicesSha256) return null;
  const a = face.mesh.geometry, b = overlay.mesh.geometry;
  if (!sameAttribute(a.attributes.position, b.attributes.position, 1405, 3)
    || !sameAttribute(a.attributes.uv, b.attributes.uv, 1405, 2)
    || !sameAttribute(a.index, b.index, 2482 * 3, 1)) return null;
  return { mesh: face.mesh, map: overlay.sourceMaterial.map };
}

export const miniFaceBlushGLSL = /* glsl */`
  uniform sampler2D uMiniBlushMap;
  uniform float uCheekWeight;

  // Signed transverse distance keeps the derivative stable across each hairline.
  float miniStroke(vec2 p, float halfLength, float slope, float radius) {
    float x = p.x + slope * p.y;
    float t = p.y / halfLength;
    float width = radius * max(0.0, 1.0 - t * t);
    float pixel = max(fwidth(x), .00001);
    return smoothstep(-.65, .65, (width - abs(x)) / pixel)
      * min(1.0, 2.0 * width / pixel);
  }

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
    float ink = miniStroke(p - vec2(.125, .536), .0063, lean + .04, .0010)
              + miniStroke(p - vec2(.135, .537), .0087, lean, .0012)
              + miniStroke(p - vec2(.145, .537), .0080, lean - .03, .0011)
              + miniStroke(p - vec2(.155, .536), .0058, lean + .02, .0009);
    float d = length(p - vec2(.168, .531));
    float aa = max(fwidth(d), .00001);
    ink += .85 * (1.0 - smoothstep(.0025 - .6 * aa, .0025 + .6 * aa, d)) * min(1.0, .005 / aa);
    float detail = smoothstep(.08, .68, uCheekWeight) * min(ink, 1.0);
    // Gain follows the .55 soft cap. Only the fine ink can reach .88.
    float factor = mix(1.25 * halo, .88, detail) * uCheekWeight;
    return mix(color, vec3(1.0, .10, .18), factor);
  }
`;

// MeshBasicMaterial uses the same linear base and UVs, before output encoding.
export function bindMiniBasicBlush(material, uniforms) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = miniFaceBlushGLSL + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      if (uCheekWeight > 0.0) diffuseColor.rgb = miniFaceBlush(diffuseColor.rgb, vMapUv);`);
  };
  material.customProgramCacheKey = () => 'mini-face-blush-basic-v1';
}
