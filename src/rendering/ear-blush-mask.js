import * as THREE from 'three';

export const EAR_BLUSH_MODEL_SHA256 = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
export const EAR_BLUSH_MATERIAL_NAME = 'WEB__Cyrene_00_Mat_Face';
const HEAD = 'Head_M';
const EAR = Object.freeze({ left: 'EarL_00_JNT', right: 'EarR_00_JNT' });
const range = (first, count) => Array.from({ length: count }, (_, i) => first + i);
const EXPECTED = Object.freeze([
  { side: 'left', first: 2531, count: 42, vertices: 37, uvMin: [.2283935546875, .02001953125], uvMax: [.27197265625, .1025390625] },
  { side: 'left', first: 2573, count: 63, vertices: 47, uvMin: [.0175628662109375, .06591796875], uvMax: [.211669921875, .171875] },
  { side: 'right', first: 3686, count: 40, vertices: 33, uvMin: [.2283935546875, .02001953125], uvMax: [.27197265625, .1005859375] },
  { side: 'right', first: 3726, count: 1, vertices: 3, uvMin: [.25390625, .07666015625], uvMax: [.2587890625, .1025390625] },
  { side: 'right', first: 3727, count: 1, vertices: 3, uvMin: [.25244140625, .07666015625], uvMax: [.2587890625, .1025390625] },
  { side: 'right', first: 3930, count: 63, vertices: 46, uvMin: [.041656494140625, .01904296875], uvMax: [.2357177734375, .125] },
]);
export const EAR_BLUSH_TRIANGLES = Object.freeze(EXPECTED.flatMap(part => range(part.first, part.count)));
const requireValue = (condition, message) => { if (!condition) throw new Error(`Ear blush: ${message}`); };
const near = (a, b) => Math.abs(a - b) <= 1e-7;
function sameNumbers(actual, expected, label) {
  requireValue(actual.length === expected.length && actual.every((value, i) => value === expected[i]), `${label} mismatch`);
}
function attribute(geometry, name, width, count = null) {
  const value = geometry.getAttribute(name);
  requireValue(value && value.itemSize === width && Number.isSafeInteger(value.count) && value.count > 0
    && (count === null || value.count === count) && typeof value.getComponent === 'function', `Invalid ${name} dimensions`);
  return value;
}
function finiteAttribute(value, label) {
  for (let i = 0; i < value.count; i++) for (let k = 0; k < value.itemSize; k++)
    requireValue(Number.isFinite(value.getComponent(i, k)), `Non-finite ${label}`);
}
function validatedInputs(geometry, skeleton) {
  requireValue(geometry?.isBufferGeometry, 'Expected BufferGeometry');
  const position = attribute(geometry, 'position', 3);
  const uv = attribute(geometry, 'uv', 2, position.count);
  const joints = attribute(geometry, 'skinIndex', 4, position.count);
  const weights = attribute(geometry, 'skinWeight', 4, position.count);
  const index = geometry.index;
  requireValue(index && index.itemSize === 1 && Number.isSafeInteger(index.count) && index.count > 0
    && index.count % 3 === 0 && !index.normalized, 'Expected non-normalized indexed triangles');
  requireValue(!joints.normalized, 'Normalized joint indices are not supported');
  requireValue(Array.isArray(skeleton?.bones) && skeleton.bones.length > 0, 'Missing skeleton');
  const boneNames = skeleton.bones.map(bone => bone?.name);
  requireValue(boneNames.every(name => typeof name === 'string' && name.length > 0), 'Unnamed skeleton bone');
  for (const name of [HEAD, ...Object.values(EAR)])
    requireValue(boneNames.filter(candidate => candidate === name).length === 1, `Missing or duplicate ${name}`);
  finiteAttribute(position, 'position'); finiteAttribute(uv, 'uv');
  const namesByVertex = [];
  for (let i = 0; i < position.count; i++) {
    const names = new Set(); let sum = 0;
    for (let k = 0; k < 4; k++) {
      const joint = joints.getComponent(i, k), weight = weights.getComponent(i, k);
      requireValue(Number.isSafeInteger(joint) && joint >= 0 && joint < boneNames.length, 'Invalid skin joint index');
      requireValue(Number.isFinite(weight) && weight >= 0 && weight <= 1 + 1e-5, 'Invalid skin weight');
      sum += weight;
      if (weight > 0) names.add(boneNames[joint]);
    }
    requireValue(Math.abs(sum - 1) <= 1e-4, 'Skin weights are not normalized');
    namesByVertex.push(names);
  }
  for (let i = 0; i < index.count; i++) {
    const vertex = index.getX(i);
    requireValue(Number.isSafeInteger(vertex) && vertex >= 0 && vertex < position.count, 'Invalid triangle index');
  }
  return { position, uv, index, namesByVertex };
}
function bounds(value, vertices) {
  return {
    min: Array.from({ length: value.itemSize }, (_, k) => Math.min(...vertices.map(v => value.getComponent(v, k)))),
    max: Array.from({ length: value.itemSize }, (_, k) => Math.max(...vertices.map(v => value.getComponent(v, k)))),
  };
}

/** Pure matching kernel. Raw INDEX connectivity only: never weld UV/normal seams.
 * x=exact ear coverage; y=Web gradient, NOT a native mask. Use the bound entry below.
 */
export function deriveEarRegions(geometry, skeleton) {
  const { position, uv, index, namesByVertex } = validatedInputs(geometry, skeleton);
  const parent = Array.from({ length: position.count }, (_, i) => i);
  function find(v) { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; }
  function union(a, b) { parent[find(a)] = find(b); }
  for (let i = 0; i < index.count; i += 3) {
    union(index.getX(i), index.getX(i + 1)); union(index.getX(i), index.getX(i + 2));
  }
  const parts = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const key = find(index.getX(i));
    if (!parts.has(key)) parts.set(key, { vertices: new Set(), triangles: [], names: new Set() });
    const part = parts.get(key); part.triangles.push(i / 3);
    for (let corner = 0; corner < 3; corner++) {
      const v = index.getX(i + corner); part.vertices.add(v);
      for (const name of namesByVertex[v]) part.names.add(name);
    }
  }
  const components = [];
  for (const part of parts.values()) {
    const sides = Object.keys(EAR).filter(side => part.names.has(EAR[side]));
    if (!sides.length) continue;
    requireValue(sides.length === 1, 'An index component joins both ears');
    const side = sides[0];
    requireValue(part.names.size === 2 && part.names.has(HEAD)
      && [...part.names].every(name => name === HEAD || name === EAR[side]), 'Ear component includes unexpected bones');
    const vertices = [...part.vertices].sort((a, b) => a - b);
    requireValue(vertices.every(v => side === 'left' ? position.getX(v) > 0 : position.getX(v) < 0), 'Ear local-X side mismatch');
    components.push({ side, vertices, triangles: part.triangles, boneNames: [...part.names].sort(),
      positionBounds: bounds(position, vertices), uvBounds: bounds(uv, vertices) });
  }
  components.sort((a, b) => a.triangles[0] - b.triangles[0]);
  const selectedVertices = [...new Set(components.flatMap(part => part.vertices))].sort((a, b) => a - b);
  const selectedTriangles = components.flatMap(part => part.triangles).sort((a, b) => a - b);
  const values = new Float32Array(position.count * 2), sides = {};
  for (const side of Object.keys(EAR)) {
    const sideParts = components.filter(part => part.side === side);
    const vertices = [...new Set(sideParts.flatMap(part => part.vertices))].sort((a, b) => a - b);
    if (!vertices.length) { sides[side] = { vertices: 0, triangles: 0, components: 0, absXRange: null }; continue; }
    const xs = vertices.map(v => Math.abs(position.getX(v))), min = Math.min(...xs), max = Math.max(...xs);
    requireValue(Number.isFinite(min) && Number.isFinite(max) && max > min, 'Degenerate ear gradient range');
    for (const v of vertices) {
      const t = Math.max(0, Math.min(1, (Math.abs(position.getX(v)) - min) / (max - min)));
      values[v * 2] = 1; values[v * 2 + 1] = t * t * (3 - 2 * t);
    }
    sides[side] = { vertices: vertices.length, triangles: sideParts.reduce((n, part) => n + part.triangles.length, 0),
      components: sideParts.length, absXRange: [min, max] };
  }
  for (let i = 0; i < index.count; i += 3) {
    const value = values[index.getX(i) * 2];
    requireValue(values[index.getX(i + 1) * 2] === value && values[index.getX(i + 2) * 2] === value, 'Mixed ear/non-ear triangle');
  }
  return { values, selectedVertices, selectedTriangles, components, componentCount: parts.size, sides };
}

/** Production entry. Actual GLB hash and genuine GLTFLoader associations supplied by engine. */
export function buildEarBlushMask({ mesh, modelSha256, association, modelJson }) {
  requireValue(typeof modelSha256 === 'string' && modelSha256.toLowerCase() === EAR_BLUSH_MODEL_SHA256, 'Model SHA-256 mismatch');
  requireValue(mesh?.isSkinnedMesh && !Array.isArray(mesh.material)
    && mesh.material?.name === EAR_BLUSH_MATERIAL_NAME, 'Runtime mesh/material mismatch');
  requireValue(Number.isSafeInteger(association?.meshes) && association.meshes >= 0 && association.primitives === 1, 'GLTF primitive association mismatch');
  const meshDef = modelJson?.meshes?.[association.meshes];
  const faceNodes = (modelJson?.nodes ?? []).filter(node => node.name === 'Face' && node.mesh === association.meshes);
  requireValue(meshDef?.name === 'Face' && meshDef.primitives?.length === 2 && faceNodes.length === 1, 'GLTF Face mesh identity mismatch');
  const primitive = meshDef.primitives[1];
  requireValue((primitive.mode ?? 4) === 4 && primitive.material === 5
    && modelJson.materials?.[5]?.name === EAR_BLUSH_MATERIAL_NAME, 'GLTF material index/name mismatch');
  const faceNode = faceNodes[0];
  requireValue(Number.isSafeInteger(faceNode.skin) && faceNode.skin >= 0, 'Missing Face skin identity');
  const skin = modelJson.skins?.[faceNode.skin];
  requireValue(Array.isArray(skin?.joints) && skin.joints.length === mesh.skeleton?.bones?.length, 'Runtime skin binding dimensions mismatch');
  requireValue(skin.joints.every((nodeIndex, i) => Number.isSafeInteger(nodeIndex)
    && typeof modelJson.nodes[nodeIndex]?.name === 'string'
    && modelJson.nodes[nodeIndex].name === mesh.skeleton.bones[i]?.name), 'Runtime skin binding names mismatch');
  const geometry = mesh.geometry;
  requireValue(geometry?.isBufferGeometry && geometry.getAttribute('position')?.count === 3172
    && geometry.index?.count === 4248 * 3 && geometry.groups.length === 0, 'Face geometry dimensions/groups mismatch');
  const drawRange = geometry.drawRange;
  requireValue(drawRange.start === 0 && (drawRange.count === Infinity || drawRange.count === geometry.index.count), 'Partial Face draw range');
  for (const [semantic, name, type, width] of [
    ['POSITION', 'position', 'VEC3', 3], ['NORMAL', 'normal', 'VEC3', 3], ['TEXCOORD_0', 'uv', 'VEC2', 2],
    ['JOINTS_0', 'skinIndex', 'VEC4', 4], ['WEIGHTS_0', 'skinWeight', 'VEC4', 4],
  ]) {
    const accessorIndex = primitive.attributes?.[semantic], accessor = modelJson.accessors?.[accessorIndex];
    requireValue(Number.isSafeInteger(accessorIndex) && accessorIndex >= 0 && accessor?.type === type && accessor.count === 3172, `${semantic} accessor binding mismatch`);
    finiteAttribute(attribute(geometry, name, width, 3172), name);
  }
  const indexAccessor = modelJson.accessors?.[primitive.indices];
  requireValue(Number.isSafeInteger(primitive.indices) && primitive.indices >= 0 && indexAccessor?.type === 'SCALAR'
    && indexAccessor.count === 4248 * 3 && [5123, 5125].includes(indexAccessor.componentType), 'Index accessor binding mismatch');
  const derived = deriveEarRegions(geometry, mesh.skeleton);
  requireValue(derived.componentCount === 97 && derived.components.length === 6
    && derived.selectedVertices.length === 169 && derived.selectedTriangles.length === 210, 'Audited ear topology counts mismatch');
  sameNumbers(derived.selectedTriangles, EAR_BLUSH_TRIANGLES, 'Audited ear triangle selection');
  for (const expected of EXPECTED) {
    const part = derived.components.find(candidate => candidate.triangles[0] === expected.first);
    requireValue(part && part.side === expected.side && part.vertices.length === expected.vertices, 'Audited ear island mismatch');
    sameNumbers(part.triangles, range(expected.first, expected.count), 'Audited ear island triangles');
    requireValue(part.uvBounds.min.every((v, i) => near(v, expected.uvMin[i]))
      && part.uvBounds.max.every((v, i) => near(v, expected.uvMax[i])), 'Audited ear UV bounds mismatch');
  }
  for (const [side, expectedVertices, expectedComponents, minX] of [
    ['left', 84, 2, .050843991339206696], ['right', 85, 4, .05084400624036789],
  ]) {
    const row = derived.sides[side];
    requireValue(row.vertices === expectedVertices && row.triangles === 105 && row.components === expectedComponents
      && near(row.absXRange?.[0], minX) && near(row.absXRange?.[1], .12794199585914612), 'Audited ear side/gradient basis mismatch');
  }
  const resultAttribute = new THREE.BufferAttribute(derived.values, 2);
  resultAttribute.name = 'Web ear region and local-X soft tint APPROX';
  return { attribute: resultAttribute, selectedVertices: derived.selectedVertices, selectedTriangles: derived.selectedTriangles,
    diagnostics: { status: 'verified', modelSha256: EAR_BLUSH_MODEL_SHA256, meshName: 'Face', primitiveIndex: 1,
      materialIndex: 5, materialName: EAR_BLUSH_MATERIAL_NAME, vertexCount: 3172, triangleCount: 4248,
      selectedVertexCount: 169, selectedTriangleCount: 210, selectedComponentCount: 6,
      sourceTextureReused: true, newTextureCreated: false, originalAttributesModified: false,
      nativeEarMaskRecovered: false, originalShaderRecovered: false, sides: derived.sides,
      policy: 'Web ear tint: exact source raw-index islands; x=binary region, y=smoothstep of original bind-local abs(POSITION.x) per ear; not a recovered native mask' } };
}
