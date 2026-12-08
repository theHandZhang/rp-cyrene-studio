import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { REFERENCE_LOOK, referenceLightingGLSL } from '../../src/rendering/reference-lighting.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';

function fixture(id = 'mini-cyrene') {
  const root = new THREE.Group(), resources = createGltfResourceOwner();
  const meshes = [], bindings = [];
  for (const [name, role] of [['肌', 'body'], ['衣1', 'body'], ['髪', 'hair'], ['颜', 'face']]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0xd9a0c8 }));
    mesh.material.name = name; root.add(mesh); meshes.push(mesh);
    bindings.push({ mesh, record: { materialName: name, role, edgeEnabled: false, edgeSize: 0,
      edgeScale: Array(mesh.geometry.attributes.position.count).fill(1), bloomEligible: false } });
  }
  resources.collect(root);
  const materials = installCompanionMaterials({ id, root, resources, renderSource: { status: 'ready', bindings } });
  return { root, meshes, materials, dispose() { materials.dispose(); resources.dispose(); } };
}

test('reference look is explicitly limited to the two supplied characters and is not a native shader claim', () => {
  assert.deepEqual(REFERENCE_LOOK.characters, ['cyrene', 'mini-cyrene']);
  assert.ok(Object.isFrozen(REFERENCE_LOOK)); assert.ok(Object.isFrozen(REFERENCE_LOOK.lightDirectionWorld));
  assert.match(REFERENCE_LOOK.policy, /heuristic.*not an extracted skin mask/);
  assert.match(referenceLightingGLSL, /pinkWeight/);
  assert.doesNotMatch(referenceLightingGLSL, /discard|gl_FragDepth|gl_FragColor|sampler2D/);
});

test('mini reference defaults reach production uniforms and the exact skin material is separate from cloth', () => {
  const f = fixture();
  assert.equal(f.materials.getState().referenceLighting.enabled, true);
  assert.equal(f.materials.getState().available.referenceLighting, true);
  for (const mesh of f.meshes) assert.equal(mesh.material.uniforms.uReferenceLighting.value, 1);
  assert.deepEqual(f.meshes.map(m => m.material.uniforms.uReferenceSkin.value), [1, 0, 0, 0]);
  assert.deepEqual(f.meshes.map(m => m.material.uniforms.uReferenceHair.value), [0, 0, 1, 0]);
  assert.deepEqual(f.meshes.map(m => m.material.uniforms.uIsFace.value), [0, 0, 0, 1]);
  f.dispose();
});

test('reference toggle is reversible and never enables itself when toon or fallback disables it', () => {
  const f = fixture(), uniforms = f.meshes.map(m => m.material.uniforms);
  assert.equal(f.materials.setFeatures({ referenceLighting: false }), true);
  for (const u of uniforms) assert.equal(u.uReferenceLighting.value, 0);
  assert.equal(f.materials.setFeatures({ referenceLighting: true, toon: false }), true);
  for (const u of uniforms) assert.equal(u.uReferenceLighting.value, 0);
  assert.equal(f.materials.getState().referenceLighting.enabled, false);
  f.materials.setFeatures({ toon: true });
  for (const u of uniforms) assert.equal(u.uReferenceLighting.value, 1);
  f.materials.useFallback('test');
  assert.equal(f.materials.getState().referenceLighting.enabled, false);
  assert.equal(f.materials.setFeatures({ referenceLighting: true }), false);
  assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial)); f.dispose();
});

test('unverified Mem sources cannot opt into the reference adaptation and reject mixed patches atomically', () => {
  const f = fixture('mem'), before = f.materials.getState();
  assert.equal(before.available.referenceLighting, false); assert.equal(before.features.referenceLighting, false);
  assert.equal(f.materials.setFeatures({ rim: false, referenceLighting: true }), false);
  assert.deepEqual(f.materials.getState().features, before.features);
  for (const mesh of f.meshes) assert.equal(mesh.material.uniforms.uReferenceLighting.value, 0);
  f.dispose();
});

test('world reference light stays fixed through camera orbit and does not mutate the original recipe light', () => {
  const f = fixture(), u = f.meshes[0].material.uniforms;
  const world = new THREE.Vector3(...REFERENCE_LOOK.lightDirectionWorld).normalize();
  for (const position of [[0, 0, 3], [3, 1, 0], [0, 0, -3]]) {
    const camera = new THREE.PerspectiveCamera(); camera.position.set(...position); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    f.materials.updateCamera(camera);
    assert.ok(u.uReferenceLightView.value.distanceTo(world.clone().transformDirection(camera.matrixWorldInverse)) < 1e-12);
    assert.ok(u.uLightView.value.distanceTo(new THREE.Vector3(-.35, .52, .78).normalize().transformDirection(camera.matrixWorldInverse)) < 1e-12);
  }
  f.dispose();
});

test('reference shading does not replace black depth occluders or original-color materials', () => {
  const f = fixture();
  f.materials.setRenderPass('emission');
  assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial && m.material.color.getHex() === 0 && m.material.depthWrite));
  f.materials.setFeatures({ toon: false, rim: false, outlines: false, innerContours: false, hairBlend: false, emission: false });
  f.materials.setRenderPass('beauty');
  assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial && m.material.color.getHex() === 0xd9a0c8));
  f.dispose();
});
