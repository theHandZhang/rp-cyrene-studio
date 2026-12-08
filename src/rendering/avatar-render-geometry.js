import * as THREE from 'three';

/** Return triangle numbers in source order. Coincident vertices at a seam remain distinct. */
export function rawIndexIslands(index, vertexCount) {
  const parents = Array.from({ length: vertexCount }, (_, i) => i);
  function find(i) { while (parents[i] !== i) { parents[i] = parents[parents[i]]; i = parents[i]; } return i; }
  function union(a, b) { parents[find(a)] = find(b); }
  for (let i = 0; i < index.count; i += 3) { union(index.getX(i), index.getX(i + 1)); union(index.getX(i), index.getX(i + 2)); }
  const components = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const id = find(index.getX(i));
    if (!components.has(id)) components.set(id, []);
    components.get(id).push(i / 3);
  }
  return [...components.values()];
}

export function facialFeatureIndices(geometry, skeleton) {
  const index = geometry.index;
  const joints = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight');
  const uv = geometry.getAttribute('uv');
  if (!index || !joints || !weights || !uv || !skeleton) return { indices: [], browTriangles: 0, lashTriangles: 0 };
  const result = { indices: [], browTriangles: 0, lashTriangles: 0 };
  for (const triangles of rawIndexIslands(index, joints.count)) {
    const indices = triangles.flatMap(t => [index.getX(3*t), index.getX(3*t+1), index.getX(3*t+2)]);
    const bones = new Set();
    let minU = Infinity, minV = Infinity;
    for (const v of new Set(indices)) {
      minU = Math.min(minU, uv.getX(v)); minV = Math.min(minV, uv.getY(v));
      for (let k = 0; k < 4; k++) if (weights.getComponent(v, k) > 1e-5)
        bones.add(skeleton.bones[joints.getComponent(v, k)]?.name ?? 'UNKNOWN');
    }
    const names = [...bones];
    const brow = names.length > 0 && names.every((name) => /^eyebrow_/.test(name));
    // Audited native Face atlas: upper eyelash/corner islands only. Not iris,
    // eye socket, skin, teeth or lips. Closed eyes keep their real skinned lashes.
    const lash = minU > 0.29 && minV > 0.73
      && names.some((name) => /^eyeup_/.test(name))
      && names.every((name) => name === 'Head_M' || /^(eyeup_|eyedn_|eyeconner_|socketUpper_)/.test(name));
    if (brow || lash) {
      result.indices.push(...indices);
      result[brow ? 'browTriangles' : 'lashTriangles'] += triangles.length;
    }
  }
  return result;
}

export function sharedSkinnedMesh(source, geometry, material, name) {
  const mesh = source.isSkinnedMesh ? new THREE.SkinnedMesh(geometry, material) : new THREE.Mesh(geometry, material);
  mesh.name = name;
  if (source.isSkinnedMesh) { mesh.bindMode = source.bindMode; mesh.bind(source.skeleton, source.bindMatrix); }
  mesh.morphTargetInfluences = source.morphTargetInfluences;
  mesh.morphTargetDictionary = source.morphTargetDictionary;
  mesh.frustumCulled = false;
  mesh.userData.avatarAuxiliary = true;
  source.add(mesh);
  return mesh;
}
