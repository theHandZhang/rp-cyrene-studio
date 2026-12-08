import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGltfResourceOwner, parseOwnedGltf } from '../../src/resources/gltf-resources.js';

// Synthetic in-memory unit fixtures, never exported or presented as game assets.
function fixture({ blend = false, mask = false, size = 2 } = {}) {
  const scene = new THREE.Group(), geometry = new THREE.BoxGeometry(size, size, size);
  const texture = new THREE.DataTexture(new Uint8Array([100, 180, 220, 255]), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ name: 'fixture-material', color: 0x83a3bb, map: texture,
    alphaMap: mask ? texture : null, alphaTest: mask ? .45 : 0, side: THREE.DoubleSide, transparent: blend });
  const mesh = new THREE.Mesh(geometry, material); mesh.name = 'fixture-mesh'; mesh.renderOrder = 99;
  const second = new THREE.Mesh(geometry, material); second.position.x = size * 2;
  scene.add(mesh, second); scene.renderOrder = 7;
  const disposed = { geometries: 0, materials: 0, textures: 0 };
  for (const [kind, item] of [['geometries', geometry], ['materials', material], ['textures', texture]]) item.addEventListener('dispose', () => disposed[kind]++);
  return { gltf: { scene, scenes: [scene] }, scene, mesh, second, geometry, material, texture, disposed };
}

test('resource owner deduplicates shared resources, closes ImageBitmap once and cleans late arrivals', () => {
  const f = fixture(), owner = createGltfResourceOwner(); let closes = 0;
  f.texture.source.data = { close() { closes++; } };
  owner.collect(f.gltf); owner.collect(f.scene); owner.collect(f.material);
  owner.dispose(); owner.dispose(); owner.collect(f.gltf);
  assert.deepEqual(f.disposed, { geometries: 1, materials: 1, textures: 1 }); assert.equal(closes, 1);
  const late = fixture(); owner.collect(late.gltf);
  assert.deepEqual(late.disposed, { geometries: 1, materials: 1, textures: 1 });
});

function inMemoryGlb({ brokenPrimitive = false } = {}) {
  const binary = Buffer.alloc(36);
  [-1, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) => binary.writeFloatLE(value, index * 4));
  const document = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0, name: 'fixture-a' }, { mesh: 0, name: 'fixture-b', translation: [4, 0, 0] }],
    buffers: [{ byteLength: binary.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: binary.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, 0, 0], max: [1, 1, 0] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ name: 'fixture-unlit', alphaMode: 'MASK', alphaCutoff: .4, doubleSided: true,
      pbrMetallicRoughness: { baseColorFactor: [.2, .4, .6, 1] }, extensions: { KHR_materials_unlit: {} } }],
    extensionsUsed: ['KHR_materials_unlit'] };
  if (brokenPrimitive) document.meshes[0].primitives.push({ attributes: { POSITION: 999 }, material: 0 });
  const text = Buffer.from(JSON.stringify(document)), json = Buffer.alloc(Math.ceil(text.length / 4) * 4, 0x20); text.copy(json);
  const result = Buffer.alloc(28 + json.length + binary.length);
  [0x46546c67, 2, result.length, json.length, 0x4e4f534a].forEach((value, index) => result.writeUInt32LE(value, index * 4));
  json.copy(result, 20); result.writeUInt32LE(binary.length, 20 + json.length); result.writeUInt32LE(0x004e4942, 24 + json.length);
  binary.copy(result, 28 + json.length);
  return result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength);
}

test('real GLTFLoader retains instance transforms and owns shared source dependencies exactly once', async () => {
  const { gltf, ownership } = await parseOwnedGltf(inMemoryGlb(), 'http://localhost:4175/assets/fixture/');
  const a = gltf.scene.getObjectByName('fixture-a'), b = gltf.scene.getObjectByName('fixture-b');
  assert.ok(a.isMesh && b.isMesh); assert.equal(a.geometry, b.geometry); assert.equal(a.material, b.material);
  assert.deepEqual(b.position.toArray(), [4, 0, 0]); assert.deepEqual(a.position.toArray(), [0, 0, 0]);
  assert.equal(a.material.alphaTest, .4); assert.equal(a.material.transparent, false);
  assert.equal(ownership.getStats().geometries, 1);
  // Three 0.186 clones for missing tangents/normals; both the original dependency
  // and the final shared render clone are owned, not leaked from the parser cache.
  assert.equal(ownership.getStats().materials, 2);
  let geometries = 0, materials = 0;
  a.geometry.addEventListener('dispose', () => geometries++); a.material.addEventListener('dispose', () => materials++);
  ownership.dispose(); ownership.dispose(); assert.equal(geometries, 1); assert.equal(materials, 1);
});

test('real parser failure disposes valid primitive allocations that finish after rejection', async () => {
  const ownership = createGltfResourceOwner(), observed = Promise.withResolvers();
  const collect = ownership.collect; let geometryDisposals = 0;
  ownership.collect = (value) => {
    if (value?.isBufferGeometry) {
      value.addEventListener('dispose', () => geometryDisposals++);
      collect(value); observed.resolve();
    } else collect(value);
  };
  await assert.rejects(parseOwnedGltf(inMemoryGlb({ brokenPrimitive: true }), 'http://localhost:4175/assets/fixture/', { ownership }));
  await observed.promise;
  assert.equal(ownership.getStats().disposed, true); assert.equal(ownership.getStats().geometries, 1);
  assert.equal(geometryDisposals, 1);
});

test('real GLTFLoader parse failures reject instead of substituting fallback geometry', async () => {
  await assert.rejects(parseOwnedGltf(new Uint8Array([1, 2, 3, 4]).buffer, 'http://localhost:4175/assets/fixture/'));
});
