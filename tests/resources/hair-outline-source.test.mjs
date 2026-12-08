import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { canonicalAttributeBytes, sha256Bytes, validateHairOutlineSource, loadHairOutlineSource } from '../../src/resources/hair-outline-source.js';
import { createHairDetailMaterial, HAIR_DETAIL_RECIPE, validHairDetailTuning } from '../../src/rendering/hair-detail-material.js';

async function fixture() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  for (const key of ['uv', 'uv1']) geometry.setAttribute(key, new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  geometry.setAttribute('color_1', new THREE.Uint8BufferAttribute([0, 0, 128, 255, 0, 0, 128, 255, 0, 0, 0, 255], 4, true));
  geometry.setIndex([0, 1, 2]);
  const binary = new ArrayBuffer(36), view = new DataView(binary);
  const sourceValues = [1, 0, 0, .6, .8, 0, 0, 0, -1];
  sourceValues.forEach((v, i) => view.setFloat32(i * 4, v, true));
  const identity = { modelSha256: 'a'.repeat(64), meshName: 'Hair', materialName: 'HairMaterial', meshIndex: 2, primitiveIndex: 0, materialIndex: 6 };
  const sidecar = { schemaVersion: 1, ...identity, sourceHash: 'b'.repeat(64), attribute: 'avatarOutlineDirection', vertexCount: 3,
    directions: { uri: 'directions.f32.bin', componentType: 5126, encoding: 'float32-le', components: 3, count: 3, byteLength: 36, sha256: await sha256Bytes(binary) },
    coverage: { uniquelyMappedVertices: 3, totalVertices: 3, distinctSourceVertices: 3, sourceVertexCount: 3, fallbackVertices: 0, unresolvedVertices: 0,
      uniquelyMappedTriangles: 1, totalTriangles: 1, distinctSourceTriangles: 1, sourceTriangleCount: 1, sourceTriangleBijection: true, reversedWindingVerified: true },
    fingerprints: {} };
  const mapping = { POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv', TEXCOORD_1: 'uv1', COLOR_1: 'color_1', indices: null };
  for (const [name, key] of Object.entries(mapping)) {
    const attr = key ? geometry.getAttribute(key) : geometry.index;
    const algorithm = key ? 'sha256-float32-le' : 'sha256-uint32-le';
    const bytes = canonicalAttributeBytes(attr, algorithm);
    sidecar.fingerprints[name] = { algorithm, components: attr.itemSize, count: attr.count, byteLength: bytes.byteLength, sha256: await sha256Bytes(bytes) };
  }
  return { geometry, sidecar, binary, identity, sourceValues };
}
const validate = (f) => validateHairOutlineSource(f.geometry, f.sidecar, f.binary, f.identity);

test('native direction validator preserves source XYZ and opposing directions without normalization/sign guesses', async () => {
  const f = await fixture();
  const result = await validate(f);
  assert.deepEqual([...result.directions], [...new Float32Array(f.sourceValues)]);
  assert.deepEqual(result.checked.sort(), ['COLOR_1', 'NORMAL', 'POSITION', 'TEXCOORD_0', 'TEXCOORD_1', 'indices']);
  assert.equal(f.geometry.getAttribute('avatarOutlineDirection'), undefined, 'validation itself must be non-mutating');
});

test('canonical fingerprints ignore buffer interleaving and preserve normalized source colors', () => {
  const data = new THREE.InterleavedBuffer(new Float32Array([99, 1, 2, 3, 88, 4, 5, 6]), 4);
  const interleaved = new THREE.InterleavedBufferAttribute(data, 3, 1);
  assert.deepEqual(canonicalAttributeBytes(interleaved, 'sha256-float32-le'), canonicalAttributeBytes(new THREE.Float32BufferAttribute([1, 2, 3, 4, 5, 6], 3), 'sha256-float32-le'));
  const color = new THREE.Uint8BufferAttribute([0, 128, 255, 255], 4, true);
  const bytes = canonicalAttributeBytes(color, 'sha256-float32-le');
  assert.equal(new DataView(bytes.buffer).getFloat32(4, true), Math.fround(128 / 255));
});

test('native direction validation fails closed for model, primitive and material identity mismatches', async () => {
  for (const key of ['modelSha256', 'meshName', 'materialName', 'meshIndex', 'primitiveIndex', 'materialIndex']) {
    const f = await fixture();
    f.sidecar[key] = typeof f.sidecar[key] === 'number' ? 999 : 'different';
    await assert.rejects(validate(f), /mismatch/);
  }
});

test('all six geometry fingerprints including COLOR_1 are mandatory and changed geometry is rejected', async () => {
  for (const key of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_1', 'indices']) {
    const f = await fixture(); delete f.sidecar.fingerprints[key];
    await assert.rejects(validate(f), /Missing/);
  }
  const f = await fixture();
  f.geometry.getAttribute('color_1').setZ(0, 0);
  await assert.rejects(validate(f), /COLOR_1 hair geometry fingerprint mismatch/);
});

test('ambiguous or incomplete vertex/triangle coverage and unverified winding are rejected', async () => {
  for (const [key, value] of [['fallbackVertices', 1], ['unresolvedVertices', 1], ['uniquelyMappedVertices', 2],
    ['totalTriangles', 0], ['uniquelyMappedTriangles', 0], ['distinctSourceTriangles', 0], ['sourceTriangleCount', 0],
    ['sourceTriangleBijection', false], ['reversedWindingVerified', false], ['sourceVertexCount', 2]]) {
    const f = await fixture(); f.sidecar.coverage[key] = value;
    await assert.rejects(validate(f));
  }
});

test('buffer truncation, corrupt data, invalid numeric directions and stale byte declarations are rejected', async () => {
  let f = await fixture(); f.binary = f.binary.slice(0, 12); await assert.rejects(validate(f), /length mismatch/);
  f = await fixture(); new DataView(f.binary).setFloat32(0, .5, true); await assert.rejects(validate(f), /SHA-256 mismatch/);
  for (const value of [NaN, Infinity, 0]) {
    f = await fixture(); const view = new DataView(f.binary);
    view.setFloat32(0, value, true);
    f.sidecar.directions.sha256 = await sha256Bytes(f.binary);
    await assert.rejects(validate(f), /direction/);
  }
  f = await fixture(); f.sidecar.fingerprints.POSITION.byteLength = 0; await assert.rejects(validate(f), /byte length mismatch/);
});

test('loader attaches only after complete verification and a failed load never modifies source geometry', async () => {
  const f = await fixture();
  const mesh = new THREE.SkinnedMesh(f.geometry, new THREE.MeshBasicMaterial({ name: f.identity.materialName })); mesh.name = 'Hair';
  const root = new THREE.Group(); root.add(mesh);
  const associations = new Map([[mesh, { meshes: 2, primitives: 0 }]]);
  const modelJson = { meshes: [null, null, { primitives: [{ material: 6 }] }], materials: Array.from({ length: 7 }, () => ({})) };
  modelJson.materials[6].name = f.identity.materialName;
  const options = { root, sidecarUrl: 'http://localhost/assets/native/manifest.json', modelSha256: f.identity.modelSha256,
    parserAssociations: associations, modelJson,
    fetchImpl: async (url) => url.endsWith('manifest.json') ? new Response(JSON.stringify(f.sidecar)) : new Response(f.binary) };
  f.sidecar.directions.sha256 = '0'.repeat(64);
  const failed = await loadHairOutlineSource(options);
  assert.equal(failed.status, 'disabled'); assert.match(failed.reason, /SHA-256/);
  assert.equal(mesh.geometry.getAttribute('avatarOutlineDirection'), undefined);
  f.sidecar.directions.sha256 = await sha256Bytes(f.binary);
  const passed = await loadHairOutlineSource(options);
  assert.equal(passed.status, 'verified');
  assert.deepEqual([...mesh.geometry.getAttribute('avatarOutlineDirection').array], [...new Float32Array(f.sourceValues)]);
});

test('a binary response arriving after the deadline cannot attach an outline attribute', async () => {
  const f = await fixture();
  const mesh = new THREE.SkinnedMesh(f.geometry, new THREE.MeshBasicMaterial({ name: f.identity.materialName })); mesh.name = 'Hair';
  const root = new THREE.Group(); root.add(mesh);
  const associations = new Map([[mesh, { meshes: 2, primitives: 0 }]]);
  const modelJson = { meshes: [null, null, { primitives: [{ material: 6 }] }], materials: Array.from({ length: 7 }, () => ({})) };
  modelJson.materials[6].name = f.identity.materialName;
  let release, reachedBinary;
  const reached = new Promise(resolve => { reachedBinary = resolve; });
  const pending = loadHairOutlineSource({ root, sidecarUrl: 'http://localhost/hair/manifest.json', modelSha256: f.identity.modelSha256,
    parserAssociations: associations, modelJson, timeoutMs: 25,
    fetchImpl: async url => url.endsWith('manifest.json') ? new Response(JSON.stringify(f.sidecar))
      : { ok: true, arrayBuffer: () => { reachedBinary(); return new Promise(resolve => { release = resolve; }); } } });
  await reached;
  assert.equal((await pending).status, 'disabled');
  release(f.binary); await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(mesh.geometry.getAttribute('avatarOutlineDirection'), undefined);
  mesh.geometry.dispose(); mesh.material.dispose();
});

test('internal material only draws depth-tested visible-hair samples and never rewrites stencil tags', () => {
  const outline = { uniforms: Object.fromEntries(['uOutlineColor', 'uOutlineTex', 'uOutlineST', 'uOutlineMix', 'uOutlineGain'].map((name) => [name, { value: null }])) };
  const material = createHairDetailMaterial(outline);
  assert.equal(material.side, THREE.BackSide); assert.equal(material.depthTest, true);
  assert.equal(material.depthFunc, THREE.LessEqualDepth); assert.equal(material.depthWrite, true);
  assert.equal(material.stencilFunc, THREE.EqualStencilFunc); assert.equal(material.stencilRef, 3);
  assert.equal(material.stencilWriteMask, 0); assert.equal(material.stencilZPass, THREE.KeepStencilOp);
  assert.equal(material.transparent, false);
  assert.equal(material.uniforms.uDepthBiasWorld.value, HAIR_DETAIL_RECIPE.depthBiasWorld);
  material.dispose();
});

test('hair tuning is explicit, bounded and rejects unknown, nonnumeric or partial-invalid inputs', () => {
  assert.equal(validHairDetailTuning({ widthCssPixels: 1.3, depthBiasWorld: .0012 }), true);
  assert.equal(validHairDetailTuning({ widthCssPixels: 0 }), true);
  for (const value of [null, [], {}, { widthCssPixels: '1.3' }, { widthCssPixels: NaN }, { depthBiasWorld: -.1 },
    { depthBiasWorld: .006 }, { widthCssPixels: 3.1 }, { widthCssPixels: 1.3, unknown: 1 }]) assert.equal(validHairDetailTuning(value), false);
});
