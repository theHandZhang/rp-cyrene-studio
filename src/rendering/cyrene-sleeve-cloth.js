import * as THREE from 'three';

// Bound to the unchanged exported Cyrene GLB. Effect_D also contains head and
// waist decorations: never opt its entire atlas into the body palette.
export const CYRENE_SLEEVE_SOURCE = Object.freeze({
  modelSha256: '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c',
  material: 'Cyrene_00_Mat_Effect_D', vertices: 2977, triangles: 2889,
  selectedVertices: 2240, selectedTriangles: 2130, selectedComponents: 267, sourceComponents: 314,
});
const isShoulderBone = name => /^(?:Shoulder_[LR]|ShoulderPart\d+_[LR]|ShoulderAss[FB]?[LR]_\d+_JNT|ShoulderRibbon[LR]_[a-z]_\d+_JNT)$/.test(name);
const isShoulderConnector = name => /^ChestRibbon[FB][LR]_\d+_JNT$/.test(name);

/** Select whole index-connected components by their ORIGINAL skin ownership,
 * not animated world height, current camera, material name alone or UV tiling.
 * Each triangle gets a constant 0/1 value; pose changes cannot move the boundary.
 */
export function selectCyreneSleeveComponents(geometry, boneNames) {
  const index = geometry.getIndex(), positions = geometry.getAttribute('position');
  const skinIndex = geometry.getAttribute('skinIndex'), skinWeight = geometry.getAttribute('skinWeight');
  const count = positions?.count;
  if (!Number.isInteger(count) || count <= 0 || !index || index.count % 3
    || skinIndex?.itemSize !== 4 || skinWeight?.itemSize !== 4
    || skinIndex.count !== count || skinWeight.count !== count || !Array.isArray(boneNames)) throw new Error('Sleeve source topology/skin attributes unavailable');
  const parent = Uint32Array.from({ length: count }, (_, i) => i);
  function find(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (ids.some(id => !Number.isInteger(id) || id < 0 || id >= count)) throw new Error('Invalid sleeve topology index');
    const root = find(ids[0]); parent[find(ids[1])] = root; parent[find(ids[2])] = root;
  }
  const totals = new Map();
  for (let i = 0; i < count; i++) {
    const root = find(i), row = totals.get(root) ?? { weight: 0, shoulder: 0, connector: 0, vertices: 0 };
    row.vertices++;
    let total = 0;
    for (let c = 0; c < 4; c++) {
      const bone = skinIndex.getComponent(i, c), weight = skinWeight.getComponent(i, c);
      if (!Number.isInteger(bone) || bone < 0 || bone >= boneNames.length || !Number.isFinite(weight) || weight < 0) throw new Error('Invalid sleeve skin influence');
      total += weight; row.weight += weight;
      if (isShoulderBone(boneNames[bone])) row.shoulder += weight;
      if (isShoulderConnector(boneNames[bone])) row.connector += weight;
    }
    if (Math.abs(total - 1) > .001) throw new Error('Unnormalized sleeve skin weights');
    totals.set(root, row);
  }
  // Four audited front/back shoulder-connector components blend with Scapula,
  // Chest and Breath bones. Their dedicated ChestRibbon ownership is 44–53%;
  // a strict majority alone would miss the two back connectors. No generic
  // chest/scapula/neck bone is treated as an eligible owner.
  const selected = new Set([...totals].filter(([, row]) => row.shoulder > row.weight * .5 || row.connector > row.weight * .4).map(([id]) => id));
  const values = Float32Array.from({ length: count }, (_, i) => selected.has(find(i)) ? 1 : 0);
  let triangles = 0;
  for (let i = 0; i < index.count; i += 3) {
    const a = values[index.getX(i)], b = values[index.getX(i + 1)], c = values[index.getX(i + 2)];
    if (a !== b || b !== c) throw new Error('Sleeve mask splits a source triangle');
    triangles += a;
  }
  return { values, selectedVertices: values.reduce((a, b) => a + b, 0), selectedTriangles: triangles,
    selectedComponents: selected.size, sourceComponents: totals.size };
}

export function buildCyreneSleeveMask({ mesh, record, modelSha256 }) {
  if (record?.sourceName !== CYRENE_SLEEVE_SOURCE.material || record?.role !== 'body') return { enabled: false, reason: 'Not the audited sleeve material' };
  if (modelSha256 !== CYRENE_SLEEVE_SOURCE.modelSha256) return { enabled: false, reason: 'Sleeve model identity mismatch' };
  try {
    const geometry = mesh.geometry;
    if (!mesh.isSkinnedMesh || geometry.getAttribute('position')?.count !== CYRENE_SLEEVE_SOURCE.vertices
      || geometry.getIndex()?.count !== CYRENE_SLEEVE_SOURCE.triangles * 3
      || geometry.getAttribute('uv')?.count !== CYRENE_SLEEVE_SOURCE.vertices
      || geometry.getAttribute('uv1')?.count !== CYRENE_SLEEVE_SOURCE.vertices) throw new Error('Sleeve primitive identity mismatch');
    const mask = selectCyreneSleeveComponents(geometry, mesh.skeleton.bones.map(bone => bone.name));
    for (const key of ['selectedVertices', 'selectedTriangles', 'selectedComponents', 'sourceComponents']) {
      if (mask[key] !== CYRENE_SLEEVE_SOURCE[key]) throw new Error(`Sleeve selection identity mismatch: ${key}`);
    }
    return { enabled: true, attribute: new THREE.BufferAttribute(mask.values, 1), diagnostics: {
      status: 'ready', selectedVertices: mask.selectedVertices, selectedTriangles: mask.selectedTriangles,
      selectedComponents: mask.selectedComponents, sourceComponents: mask.sourceComponents,
      modelSha256, material: record.sourceName,
      policy: 'Whole shoulder-owned Effect components and four audited shoulder connectors; fragment source-color mask limits tint to neutral cloth. No skin, head/waist decoration, source UV, alpha or emission edits.',
    } };
  } catch (error) { return { enabled: false, reason: String(error.message ?? error) }; }
}
