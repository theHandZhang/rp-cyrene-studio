import * as THREE from 'three';

// The loader pins the GLB and PMX sidecar. Recheck the material objects and
// untransformed UV0 atlases that the two face shaders will actually sample.
export function blushPrimitive(bindings, { slot, name, role, vertices, triangles, texture, index, size, mode = 'OPAQUE' }) {
  const rows = bindings.filter(({ record }) => record.mesh === 0 && record.primitive === slot);
  if (rows.length !== 1) return null;
  const { mesh, record, sourceMaterial: material } = rows[0];
  const map = material?.map, geometry = mesh?.geometry;
  const transparent = mode === 'BLEND', alpha = transparent ? 0 : 1;
  if (record.material !== slot || record.materialName !== name || record.role !== role
    || record.vertexCount !== vertices || record.triangleCount !== triangles
    || record.sourceTextureIndex !== index || record.sourceTextureName !== texture
    || record.alphaMode !== mode || record.sourceAlpha !== alpha
    || !mesh?.isSkinnedMesh || mesh.material !== material || material?.name !== name
    || material.transparent !== transparent || material.opacity !== alpha
    || !map?.isTexture || map.name !== texture || map.flipY !== false || map.colorSpace !== THREE.SRGBColorSpace
    || map.image?.width !== size || map.image.height !== size || map.channel !== 0
    || map.offset?.x !== 0 || map.offset.y !== 0 || map.repeat?.x !== 1 || map.repeat.y !== 1 || map.rotation !== 0
    || geometry?.attributes.position?.count !== vertices || geometry.attributes.position.itemSize !== 3
    || geometry.attributes.uv?.count !== vertices || geometry.attributes.uv.itemSize !== 2
    || geometry.index?.count !== triangles * 3 || geometry.index.itemSize !== 1) return null;
  return rows[0];
}

export const cheekInkGLSL = /* glsl */`
  uniform float uCheekWeight;

  // Differentiate signed distance before folding at the center of the line.
  // Reduce coverage as a tapered tip becomes narrower than a screen pixel.
  float cheekStroke(vec2 p, float halfLength, float slope, float radius) {
    float x = p.x + slope * p.y;
    float t = p.y / halfLength;
    float width = radius * max(0.0, 1.0 - t * t);
    float pixel = max(fwidth(x), .00001);
    return smoothstep(-.65, .65, (width - abs(x)) / pixel)
      * min(1.0, 2.0 * width / pixel);
  }

  float cheekDot(vec2 p, float radius) {
    float d = length(p);
    float aa = max(fwidth(d), .00001);
    return .85 * (1.0 - smoothstep(radius - .6 * aa, radius + .6 * aa, d)) * min(1.0, (2.0 * radius) / aa);
  }
`;

// MeshBasicMaterial uses the same linear base and UVs, before output encoding.
export function bindBasicBlush(material, uniforms, { glsl, tint }) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = glsl + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      if (uCheekWeight > 0.0) diffuseColor.rgb = ${tint}(diffuseColor.rgb, vMapUv);`);
  };
  material.customProgramCacheKey = () => tint + '-basic-v1';
}
