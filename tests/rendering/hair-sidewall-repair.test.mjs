import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { buildHairSidewallRepair, deriveSidewallWidthOverrides, HAIR_SIDEWALL_TRIANGLES } from '../../src/rendering/hair-sidewall-repair.js';
import { canonicalAttributeBytes } from '../../src/resources/hair-outline-source.js';

const MODEL_URL = new URL('../../public/assets/cyrene-reactions-v12/avatar.glb', import.meta.url);
const SIDECAR_URL = new URL('../../public/assets/cyrene-hair-outline-v06/manifest.json', import.meta.url);
const DIRECTIONS_URL = new URL('../../public/assets/cyrene-hair-outline-v06/directions.f32.bin', import.meta.url);
const missingLocalAssets = [MODEL_URL, SIDECAR_URL, DIRECTIONS_URL].filter((url) => !existsSync(url));
const realAssetTests = { skip: missingLocalAssets.length
  ? `Requires the private v12 avatar GLB and verified Hair sidecar assets (${missingLocalAssets.length} missing); small fixtures still run`
  : false };
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function smallFixture() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 4, 4, 4,
  ], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(24), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('avatarOutlineDirection', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [-.5, 0, .75]).flat(), 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 1, 0, 0,
  ], 3));
  geometry.setAttribute('color_1', new THREE.Uint8BufferAttribute([
    20, 30, 0, 255, 20, 30, 0, 255, 20, 30, 85, 255,
    20, 30, 128, 255, 20, 30, 128, 255, 20, 30, 0, 255,
  ], 4, true));
  geometry.setIndex([0, 1, 2, 3, 4, 5]);
  return geometry;
}
const derive = (geometry, triangleIndices = [0]) => deriveSidewallWidthOverrides({ geometry, triangleIndices });

test('small fixture derives exact positive-B seam witnesses without mutating any source channel', () => {
  const geometry = smallFixture();
  try {
    const before = Object.fromEntries(Object.entries(geometry.attributes).map(([key, attribute]) => [key, [...attribute.array]]));
    const result = derive(geometry);
    assert.deepEqual(result.indices, [0, 1, 2]);
    assert.deepEqual(result.selectedVertices, [0, 1, 2]);
    assert.deepEqual(result.widthOverrides, [
      { vertex: 0, twinVertex: 3, twinVertices: [3], before: 0, after: 128 / 255 },
      { vertex: 1, twinVertex: 4, twinVertices: [4], before: 0, after: 128 / 255 },
    ]);
    assert.equal(geometry.attributes.color_1.getZ(2), 1 / 3, 'positive tip width is not overridden');
    assert.equal(geometry.attributes.color_1.getZ(5), 0, 'unselected zero-B vertex is not restored');
    for (const [key, attribute] of Object.entries(geometry.attributes)) assert.deepEqual([...attribute.array], before[key]);
    assert.deepEqual([...geometry.index.array], [0, 1, 2, 3, 4, 5]);
  } finally { geometry.dispose(); }
});

test('matching never substitutes nearby positions, different skinning or reversed native directions', () => {
  for (const [attribute, component, value] of [
    ['position', 0, 1e-8], ['skinIndex', 0, 1], ['skinWeight', 0, .99], ['avatarOutlineDirection', 0, .5],
  ]) {
    const geometry = smallFixture();
    try {
      geometry.attributes[attribute].setComponent(3, component, value);
      assert.throws(() => derive(geometry), /No exact positive-B twin for vertex 0/);
    } finally { geometry.dispose(); }
  }
});

test('multiple matching witnesses must agree exactly on positive B; conflicting values fail closed', () => {
  const geometry = smallFixture();
  try {
    geometry.attributes.position.setXYZ(5, 0, 0, 0);
    geometry.attributes.color_1.setZ(5, 128 / 255);
    assert.deepEqual(derive(geometry).widthOverrides[0].twinVertices, [3, 5]);
    geometry.attributes.color_1.setZ(5, 127 / 255);
    assert.throws(() => derive(geometry), /Conflicting positive-B twins/);
  } finally { geometry.dispose(); }
});

test('missing attributes, invalid selections and non-finite data reject rather than guessing', () => {
  for (const triangles of [[], [0, 0], [-1], [.5], [2]]) {
    const geometry = smallFixture();
    try { assert.throws(() => derive(geometry, triangles), /triangle/i); }
    finally { geometry.dispose(); }
  }
  let geometry = smallFixture();
  geometry.deleteAttribute('skinWeight');
  assert.throws(() => derive(geometry), /skinWeight/); geometry.dispose();
  geometry = smallFixture();
  geometry.attributes.avatarOutlineDirection.setX(3, NaN);
  assert.throws(() => derive(geometry), /Non-finite/); geometry.dispose();
  geometry = smallFixture(); geometry.index.setX(0, 99);
  assert.throws(() => derive(geometry), /vertex outside/); geometry.dispose();
});

// Read-only real-asset fixture: parse only the existing GLB binary attributes.
// No model exporter, browser, textures, server or fixture files are created.
function realHairFixture({ normalizeWeights = true } = {}) {
  const bytes = readFileSync(MODEL_URL);
  const modelSha256 = sha256(bytes);
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  const jsonLength = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
  const binHeader = 20 + jsonLength;
  assert.equal(bytes.readUInt32LE(binHeader + 4), 0x004e4942);
  const binary = bytes.subarray(binHeader + 8, binHeader + 8 + bytes.readUInt32LE(binHeader));
  const types = {
    5120: [Int8Array, 'getInt8', 1], 5121: [Uint8Array, 'getUint8', 1],
    5122: [Int16Array, 'getInt16', 2], 5123: [Uint16Array, 'getUint16', 2],
    5125: [Uint32Array, 'getUint32', 4], 5126: [Float32Array, 'getFloat32', 4],
  };
  function accessor(index) {
    const record = doc.accessors[index], buffer = doc.bufferViews[record.bufferView];
    assert.equal(record.sparse, undefined);
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[record.type];
    const [Type, method, size] = types[record.componentType];
    const values = new Type(record.count * components);
    const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    const offset = (buffer.byteOffset ?? 0) + (record.byteOffset ?? 0);
    const stride = buffer.byteStride ?? components * size;
    for (let vertex = 0; vertex < record.count; vertex++) for (let component = 0; component < components; component++) {
      values[vertex * components + component] = view[method](offset + vertex * stride + component * size, true);
    }
    return new THREE.BufferAttribute(values, components, Boolean(record.normalized));
  }
  const primitive = doc.meshes[2].primitives[0];
  assert.equal(doc.meshes[2].name, 'Hair');
  assert.equal(doc.materials[primitive.material].name, 'WEB__Cyrene_00_Mat_Hair');
  const names = { POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv', TEXCOORD_1: 'uv1',
    COLOR_0: 'color', COLOR_1: 'color_1', COLOR_2: 'color_2', JOINTS_0: 'skinIndex', WEIGHTS_0: 'skinWeight' };
  const geometry = new THREE.BufferGeometry();
  for (const [key, index] of Object.entries(primitive.attributes)) geometry.setAttribute(names[key], accessor(index));
  geometry.setIndex(accessor(primitive.indices));
  if (normalizeWeights) {
    // Match GLTFLoader, including float32 writeback; never alter file bytes.
    const skinned = new THREE.SkinnedMesh(geometry);
    skinned.normalizeSkinWeights();
    skinned.material.dispose();
  }
  const sidecar = JSON.parse(readFileSync(SIDECAR_URL, 'utf8'));
  assert.equal(modelSha256, sidecar.modelSha256, 'the original GLB bytes must match the verified package');
  const directionBytes = readFileSync(DIRECTIONS_URL);
  const view = new DataView(directionBytes.buffer, directionBytes.byteOffset, directionBytes.byteLength);
  const directions = new Float32Array(directionBytes.byteLength / 4);
  for (let i = 0; i < directions.length; i++) directions[i] = view.getFloat32(i * 4, true);
  geometry.setAttribute('avatarOutlineDirection', new THREE.BufferAttribute(directions, 3));
  geometry.setAttribute('avatarSourceColor', geometry.attributes.color_1);
  const source = { status: 'verified', enabled: true, modelSha256: sidecar.modelSha256, sourceHash: sidecar.sourceHash,
    directionSha256: sidecar.directions.sha256, meshName: sidecar.meshName, materialName: sidecar.materialName,
    vertexCount: sidecar.vertexCount, coverage: { ...sidecar.coverage }, checkedFingerprints: Object.keys(sidecar.fingerprints) };
  return { geometry, source };
}

test('real pinned Hair produces only the audited closed sidewall and preserves all source data', realAssetTests, async () => {
  const { geometry, source } = realHairFixture();
  const before = Object.fromEntries(Object.entries(geometry.attributes).map(([key, attribute]) =>
    [key, canonicalAttributeBytes(attribute, key === 'skinIndex' ? 'sha256-uint32-le' : 'sha256-float32-le')]));
  const originalIndex = [...geometry.index.array];
  const originalColor = geometry.attributes.avatarSourceColor;
  let repair;
  try {
    const result = await buildHairSidewallRepair({ geometry, source });
    repair = result.geometry;
    assert.equal(result.diagnostics.originalShaderRecovered, false);
    assert.deepEqual(result.diagnostics.triangleIndices, Array.from({ length: 22 }, (_, i) => 4123 + i));
    assert.equal(result.diagnostics.triangleCount, 22);
    assert.equal(result.diagnostics.selectedVertexCount, 24);
    assert.equal(result.diagnostics.widthOverrides.length, 22);
    assert.deepEqual(result.diagnostics.widthOverrides.map((row) => row.vertex), Array.from({ length: 22 }, (_, i) => 3077 + i));
    assert.ok(result.diagnostics.widthOverrides.every((row) => row.twinVertices.length === 1 && row.after === 128 / 255));
    assert.deepEqual([...repair.index.array], HAIR_SIDEWALL_TRIANGLES.flatMap((triangle) => originalIndex.slice(triangle * 3, triangle * 3 + 3)));
    assert.notEqual(repair.index, geometry.index);
    assert.notEqual(repair.attributes.avatarSourceColor, originalColor);
    assert.notEqual(repair.attributes.avatarSourceColor.array, originalColor.array);
    for (const [key, attribute] of Object.entries(geometry.attributes)) {
      if (key !== 'avatarSourceColor') assert.equal(repair.attributes[key], attribute, `${key} must be borrowed, not recomputed`);
      assert.deepEqual(canonicalAttributeBytes(attribute, key === 'skinIndex' ? 'sha256-uint32-le' : 'sha256-float32-le'), before[key]);
    }
    assert.deepEqual([...geometry.index.array], originalIndex);
    const changed = [];
    for (let vertex = 0; vertex < originalColor.count; vertex++) for (let component = 0; component < 4; component++) {
      const oldValue = originalColor.getComponent(vertex, component);
      const newValue = repair.attributes.avatarSourceColor.getComponent(vertex, component);
      if (oldValue !== newValue) { assert.equal(component, 2); changed.push(vertex); }
    }
    assert.deepEqual(changed, Array.from({ length: 22 }, (_, i) => 3077 + i));
    assert.equal(repair.attributes.avatarSourceColor.getZ(3076), 128 / 255, 'original root width remains unchanged');
    assert.equal(repair.attributes.avatarSourceColor.getZ(3099), 1 / 3, 'original tip width remains unchanged');
    assert.equal(repair.attributes.avatarSourceColor.getZ(52), 0, 'other zero-B patches stay disabled');
    let disposedSource = 0;
    geometry.addEventListener('dispose', () => disposedSource++);
    repair.dispose(); repair = null;
    assert.equal(disposedSource, 0);
  } finally { repair?.dispose(); geometry.dispose(); }
});

test('runtime builder rejects unverified or mismatched provenance before allocating a helper', realAssetTests, async () => {
  const { geometry, source } = realHairFixture();
  try {
    for (const [key, value] of [['status', 'disabled'], ['enabled', false], ['modelSha256', '0'.repeat(64)],
      ['sourceHash', '0'.repeat(64)], ['directionSha256', '0'.repeat(64)], ['meshName', 'Body'],
      ['materialName', 'other'], ['vertexCount', 5933], ['checkedFingerprints', []]]) {
      await assert.rejects(buildHairSidewallRepair({ geometry, source: { ...source, [key]: value } }), /Hair sidewall repair/);
    }
    await assert.rejects(buildHairSidewallRepair({ geometry, source: { ...source, coverage: { ...source.coverage, fallbackVertices: 1 } } }), /vertex coverage/);
    await assert.rejects(buildHairSidewallRepair({ geometry, source: { ...source, coverage: { ...source.coverage, reversedWindingVerified: false } } }), /topology/);
    const small = smallFixture();
    try { await assert.rejects(buildHairSidewallRepair({ geometry: small, source }), /binding dimensions/); }
    finally { small.dispose(); }
  } finally { geometry.dispose(); }
});

test('actual geometry, source width, skinning, directions and index mutations reject even with a verified status', realAssetTests, async () => {
  for (const [name, component] of [['position', 0], ['normal', 0], ['uv', 0], ['uv1', 0],
    ['color_1', 2], ['skinIndex', 0], ['skinWeight', 0], ['avatarOutlineDirection', 0], [null, 0]]) {
    const { geometry, source } = realHairFixture();
    try {
      const attribute = name ? geometry.getAttribute(name) : geometry.index;
      const increment = name === 'color_1' ? 1 / 255 : name === 'skinIndex' || name === null ? 1 : .001;
      attribute.setComponent(0, component, attribute.getComponent(0, component) + increment);
      await assert.rejects(buildHairSidewallRepair({ geometry, source }), /binding SHA-256 mismatch/);
    } finally { geometry.dispose(); }
  }
});

test('changed color alias or unexpected morph data also fail closed', realAssetTests, async () => {
  let fixture = realHairFixture();
  try {
    fixture.geometry.setAttribute('avatarSourceColor', fixture.geometry.attributes.color_1.clone());
    fixture.geometry.attributes.avatarSourceColor.setZ(3077, 128 / 255);
    await assert.rejects(buildHairSidewallRepair(fixture), /Source-color alias differs/);
  } finally { fixture.geometry.dispose(); }
  fixture = realHairFixture();
  try {
    fixture.geometry.morphAttributes.position = [fixture.geometry.attributes.position.clone()];
    await assert.rejects(buildHairSidewallRepair(fixture), /Unexpected Hair morph/);
  } finally { fixture.geometry.dispose(); }
});
