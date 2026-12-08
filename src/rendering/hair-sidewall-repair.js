import * as THREE from 'three';
import { canonicalAttributeBytes, sha256Bytes } from '../resources/hair-outline-source.js';

// An explicit Web presentation override, NOT recovery of the source shader.
// This closed ear-front strand has a deliberately B=0 seam-split sidewall.
// Only its audited triangle subset may borrow the positive width of EXACT
// position/skin/native-direction twins. Original attributes are never changed.
const MODEL_SHA256 = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
const SOURCE_SHA256 = 'ab846608cc82fce8afbedad640c9026792f68be4bc18512fe0c763fc453694c7';
const DIRECTION_SHA256 = '086675c68edeb27a3489d2c162deaf900fce7e53b799f915bb3a0c2f1afb29ba';
const VERTEX_COUNT = 5934;
const TRIANGLE_COUNT = 7846;
// 4123 is the small transition cap: it adds one already-positive-B vertex,
// not another zero-B override. Stop at 4144, the original B=1/3 tip cap.
export const HAIR_SIDEWALL_TRIANGLES = Object.freeze(Array.from({ length: 22 }, (_, i) => 4123 + i));
const REQUIRED_SOURCE_FINGERPRINTS = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_1', 'indices'];
const BINDINGS = Object.freeze([
  ['POSITION', 'position', 3, 'sha256-float32-le', '2063105e59d43686149662c7f27c2f7bedab2ca8bb98344e0f07ce824c7ba3a3'],
  ['NORMAL', 'normal', 3, 'sha256-float32-le', '1ceb2ad253c81311d513ce34c0a3027595b6a539efb39ed62b697730e51bc777'],
  ['TEXCOORD_0', 'uv', 2, 'sha256-float32-le', 'bcc468e6408918d0f141a771013333f2b894196c521d5427039eeafa8c754333'],
  ['TEXCOORD_1', 'uv1', 2, 'sha256-float32-le', '27752d4676f84fe02db556d55974130aece4060bd61b6341d63ad0720b36969f'],
  ['COLOR_1', 'color_1', 4, 'sha256-float32-le', 'ca988a79c01884c8f7acf5bf833acbf362b6ede3187993055cd830e1a2281a9c'],
  ['JOINTS_0', 'skinIndex', 4, 'sha256-uint32-le', 'f546c7159572ed1164b8c636eaaa048f2fa9e999bf3d70d4bda8114e5178fbf5'],
  // GLTFLoader calls SkinnedMesh.normalizeSkinWeights after decoding the GLB.
  // Pin that exact float32 runtime result, NOT the unnormalized file accessor.
  ['WEIGHTS_0 (GLTFLoader-normalized)', 'skinWeight', 4, 'sha256-float32-le', '480199472dafede00cd8a5fe20e663722446053f4705b2a811bcf6d1d2a7463b'],
  ['native directions', 'avatarOutlineDirection', 3, 'sha256-float32-le', DIRECTION_SHA256],
  ['indices', null, 1, 'sha256-uint32-le', '7a4b38aef61deea2a996d2b18a2f3677023ef5075c36d0e8cec2a090f53eaa39'],
]);
const requireValue = (condition, message) => { if (!condition) throw new Error(`Hair sidewall repair: ${message}`); };

function requiredAttribute(geometry, name, components, count) {
  const attribute = geometry.getAttribute(name);
  requireValue(attribute && attribute.itemSize === components && attribute.count === count, `Invalid ${name} dimensions`);
  return attribute;
}

/**
 * Pure, untrusted-input matching kernel, exported for small fixture tests.
 * It does NOT authorize a repair or allocate geometry. Runtime callers must
 * use buildHairSidewallRepair, which verifies the pinned binding first.
 */
export function deriveSidewallWidthOverrides({ geometry, triangleIndices }) {
  requireValue(geometry?.isBufferGeometry, 'Expected BufferGeometry');
  const position = geometry.getAttribute('position');
  const count = position?.count;
  requireValue(Number.isSafeInteger(count) && count > 0, 'Missing positions');
  const attributes = [
    requiredAttribute(geometry, 'position', 3, count),
    requiredAttribute(geometry, 'skinIndex', 4, count),
    requiredAttribute(geometry, 'skinWeight', 4, count),
    requiredAttribute(geometry, 'avatarOutlineDirection', 3, count),
  ];
  const color = requiredAttribute(geometry, 'color_1', 4, count);
  const index = geometry.index;
  requireValue(index?.itemSize === 1 && index.count > 0 && index.count % 3 === 0, 'Expected indexed triangles');
  requireValue(Array.isArray(triangleIndices) && triangleIndices.length > 0
    && new Set(triangleIndices).size === triangleIndices.length, 'Invalid or duplicate selected triangles');
  const indices = [], selected = new Set();
  for (const triangle of triangleIndices) {
    requireValue(Number.isSafeInteger(triangle) && triangle >= 0 && triangle < index.count / 3, 'Selected triangle outside geometry');
    for (let corner = 0; corner < 3; corner++) {
      const vertex = index.getX(triangle * 3 + corner);
      requireValue(Number.isSafeInteger(vertex) && vertex >= 0 && vertex < count, 'Selected vertex outside geometry');
      indices.push(vertex); selected.add(vertex);
    }
  }
  const keys = [], widths = [], twins = new Map();
  for (let vertex = 0; vertex < count; vertex++) {
    const values = [];
    for (const attribute of attributes) for (let component = 0; component < attribute.itemSize; component++) {
      const value = attribute.getComponent(vertex, component);
      requireValue(Number.isFinite(value), 'Non-finite matching attribute');
      values.push(value);
    }
    // Equality of decoded components, without rounding, nearest-point matching,
    // normal hemisphere correction, tangent W, or UV/normal seam welding.
    const key = values.join('|');
    const width = color.getZ(vertex);
    requireValue(Number.isFinite(width) && width >= 0 && width <= 1, 'Invalid source B width');
    keys.push(key); widths.push(width);
    if (width > 0) {
      if (!twins.has(key)) twins.set(key, []);
      twins.get(key).push(vertex);
    }
  }
  const selectedVertices = [...selected].sort((a, b) => a - b);
  const widthOverrides = [];
  for (const vertex of selectedVertices) {
    if (widths[vertex] !== 0) continue;
    const matches = twins.get(keys[vertex]) ?? [];
    requireValue(matches.length > 0, `No exact positive-B twin for vertex ${vertex}`);
    const width = widths[matches[0]];
    requireValue(matches.every((candidate) => widths[candidate] === width), `Conflicting positive-B twins for vertex ${vertex}`);
    widthOverrides.push({ vertex, twinVertex: matches[0], twinVertices: [...matches], before: 0, after: width });
  }
  requireValue(widthOverrides.length > 0, 'Selected sidewall has no zero-width vertices');
  return { indices, selectedVertices, widthOverrides };
}

async function verifyBinding(geometry, source) {
  requireValue(source?.status === 'verified' && source.enabled === true, 'Verified native Hair source required');
  requireValue(source.modelSha256 === MODEL_SHA256, 'Model SHA-256 mismatch');
  requireValue(source.sourceHash === SOURCE_SHA256, 'Original Hair source SHA-256 mismatch');
  requireValue(source.directionSha256 === DIRECTION_SHA256, 'Native direction SHA-256 mismatch');
  requireValue(source.meshName === 'Hair' && source.materialName === 'WEB__Cyrene_00_Mat_Hair'
    && source.vertexCount === VERTEX_COUNT, 'Hair mesh/material identity mismatch');
  requireValue(Array.isArray(source.checkedFingerprints)
    && REQUIRED_SOURCE_FINGERPRINTS.every((key) => source.checkedFingerprints.includes(key)), 'Incomplete verified source binding');
  const coverage = source.coverage;
  requireValue(coverage?.uniquelyMappedVertices === VERTEX_COUNT && coverage.totalVertices === VERTEX_COUNT
    && coverage.distinctSourceVertices === 5919 && coverage.sourceVertexCount === 5919
    && coverage.fallbackVertices === 0 && coverage.unresolvedVertices === 0, 'Incomplete verified vertex coverage');
  requireValue(['uniquelyMappedTriangles', 'totalTriangles', 'distinctSourceTriangles', 'sourceTriangleCount']
    .every((key) => coverage[key] === TRIANGLE_COUNT)
    && coverage.sourceTriangleBijection === true && coverage.reversedWindingVerified === true, 'Incomplete verified topology');
  requireValue(geometry?.isBufferGeometry, 'Expected BufferGeometry');
  for (const [label, name, components, algorithm, digest] of BINDINGS) {
    const attribute = name ? geometry.getAttribute(name) : geometry.index;
    requireValue(attribute?.itemSize === components
      && attribute.count === (name ? VERTEX_COUNT : TRIANGLE_COUNT * 3), `${label} binding dimensions mismatch`);
    const bytes = canonicalAttributeBytes(attribute, algorithm);
    requireValue(await sha256Bytes(bytes) === digest, `${label} binding SHA-256 mismatch`);
  }
  const alias = geometry.getAttribute('avatarSourceColor');
  if (alias) {
    requireValue(alias.count === VERTEX_COUNT && alias.itemSize === 4, 'Source-color alias dimensions mismatch');
    requireValue(await sha256Bytes(canonicalAttributeBytes(alias, 'sha256-float32-le')) === BINDINGS[4][4], 'Source-color alias differs from original COLOR_1');
  }
  requireValue(Object.values(geometry.morphAttributes).every((attributes) => attributes.length === 0), 'Unexpected Hair morph attributes');
}

/**
 * Fail closed by throwing before allocation on ANY identity/data/matching error.
 * Returns new helper geometry: borrowed source attributes, a private index subset,
 * and a private avatarSourceColor clone. The caller owns/disposes this geometry;
 * it must not mutate the borrowed attributes or dispose the shared source mesh.
 */
export async function buildHairSidewallRepair({ geometry, source }) {
  await verifyBinding(geometry, source);
  const { indices, selectedVertices, widthOverrides } = deriveSidewallWidthOverrides({ geometry, triangleIndices: HAIR_SIDEWALL_TRIANGLES });
  requireValue(selectedVertices.length === 24 && indices.length === 66, 'Audited sidewall selection changed');
  requireValue(widthOverrides.length === 22 && widthOverrides.every((row, i) => row.vertex === 3077 + i
    && row.twinVertices.length === 1 && row.after === 128 / 255), 'Audited sidewall width witnesses changed');
  const color = (geometry.getAttribute('avatarSourceColor') ?? geometry.getAttribute('color_1')).clone();
  for (const { vertex, after } of widthOverrides) color.setZ(vertex, after);
  const repair = new THREE.BufferGeometry();
  repair.name = 'Hair / audited ear-front sidewall width override APPROX';
  for (const [name, attribute] of Object.entries(geometry.attributes)) repair.setAttribute(name, attribute);
  repair.setAttribute('avatarSourceColor', color);
  repair.setIndex(indices);
  repair.morphAttributes = geometry.morphAttributes;
  repair.morphTargetsRelative = geometry.morphTargetsRelative;
  repair.boundingBox = geometry.boundingBox;
  repair.boundingSphere = geometry.boundingSphere;
  const diagnostics = {
    policy: 'Web-only width override on a closed B=0 ear-front sidewall; source data and source intent are not rewritten',
    modelSha256: MODEL_SHA256, sourceHash: SOURCE_SHA256, directionSha256: DIRECTION_SHA256,
    triangleIndices: [...HAIR_SIDEWALL_TRIANGLES], triangleCount: indices.length / 3,
    selectedVertexCount: selectedVertices.length, widthOverrides,
    bindingFingerprints: BINDINGS.map(([label]) => label),
    matching: 'Exact decoded POSITION + JOINTS_0 + loader-normalized WEIGHTS_0 + native T.xyz; unique agreeing positive-B seam witness',
    skinWeightPolicy: 'Exact float32 result of THREE.SkinnedMesh.normalizeSkinWeights as used by GLTFLoader; original GLB bytes unchanged',
    rootCap: 4123, tipCap: 4144, originalShaderRecovered: false,
  };
  return { geometry: repair, diagnostics };
}
