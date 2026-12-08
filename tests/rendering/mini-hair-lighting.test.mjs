import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createMiniHairLighting, MINI_HAIR_VOLUME } from '../../src/rendering/mini-hair-lighting.js';

function fixture() {
  const root = new THREE.Group(), head = new THREE.Bone(), mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 1), new THREE.MeshBasicMaterial());
  mesh.position.set(.2, .3, -.1); root.add(head); head.add(mesh); root.updateMatrixWorld(true);
  return { root, head, mesh, bindings: [{ mesh, record: { role: 'hair' } }] };
}
function buffers(f) { return Object.fromEntries(Object.entries(f.mesh.geometry.attributes).map(([k, a]) => [k, [...a.array]])); }
function cleanup(f) { f.mesh.geometry.dispose(); f.mesh.material.dispose(); }

test('mini hair proxy is source-preserving and uses only hair bounds in head-local space', () => {
  const f = fixture(), before = buffers(f), h = createMiniHairLighting({ id: 'mini-cyrene', ...f });
  assert.equal(h.getState().enabled, true); assert.equal(h.uniforms.uHairVolumeBlend.value, MINI_HAIR_VOLUME.blend);
  assert.ok(h.uniforms.uHairVolumeCenter.value.distanceTo(new THREE.Vector3(.2, .3, -.1)) < 1e-12);
  assert.deepEqual(h.uniforms.uHairVolumeInverseRadiiSquared.value.toArray(), [1, 1 / 2.25, 4]);
  assert.deepEqual(buffers(f), before);
  const state = h.getState(); state.center[0] = 123; state.band[0] = 123;
  assert.notEqual(h.getState().center[0], 123); assert.deepEqual(h.getState().band, [.48, .76]); cleanup(f);
});

test('calibration does not depend on world translation, rotation or actor scale', () => {
  const f = fixture(), first = createMiniHairLighting({ id: 'mini-cyrene', ...f });
  f.root.position.set(5, -8, 3); f.root.rotation.set(.2, .6, -.4); f.root.scale.set(2, 3, 4);
  f.head.rotation.set(.1, -.3, .4); f.root.updateMatrixWorld(true);
  const next = createMiniHairLighting({ id: 'mini-cyrene', ...f });
  assert.ok(next.uniforms.uHairVolumeCenter.value.distanceTo(first.uniforms.uHairVolumeCenter.value) < 1e-12);
  assert.ok(next.uniforms.uHairVolumeInverseRadiiSquared.value.distanceTo(first.uniforms.uHairVolumeInverseRadiiSquared.value) < 1e-12); cleanup(f);
});

test('camera and moving head transforms agree with independent world-space normals', () => {
  const f = fixture(), h = createMiniHairLighting({ id: 'mini-cyrene', ...f }), original = buffers(f);
  for (const angle of [0, .4, -.7]) {
    f.head.rotation.set(.2, angle, -.1); f.root.position.set(1, 2, -3); f.root.scale.setScalar(2); f.root.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(); camera.position.set(Math.sin(angle) * 4, 3, Math.cos(angle) * 4); camera.lookAt(1, 2, -3); camera.updateMatrixWorld(true); h.updateCamera(camera);
    const local = new THREE.Vector3(.9, 1, .3), view = local.clone().applyMatrix4(f.head.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    assert.ok(view.clone().applyMatrix4(h.uniforms.uHairViewToHead.value).distanceTo(local) < 1e-11);
    const gradient = local.clone().sub(h.uniforms.uHairVolumeCenter.value).multiply(h.uniforms.uHairVolumeInverseRadiiSquared.value).normalize();
    const actual = gradient.clone().applyMatrix3(h.uniforms.uHairNormalToView.value).normalize();
    const expected = gradient.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(f.head.matrixWorld)).normalize().transformDirection(camera.matrixWorldInverse);
    assert.ok(actual.distanceTo(expected) < 1e-12);
  }
  assert.deepEqual(buffers(f), original); cleanup(f);
});

test('other characters, missing head, absent hair and degenerate bounds retain original normals', () => {
  const f = fixture();
  for (const params of [{ id: 'mem', ...f }, { id: 'cyrene', ...f }, { id: 'mini-cyrene', ...f, head: null }, { id: 'mini-cyrene', ...f, bindings: [] }, { id: 'mini-cyrene', ...f, bindings: [{ mesh: f.mesh, record: { role: 'face' } }] }]) {
    const h = createMiniHairLighting(params); assert.equal(h.getState().enabled, false); assert.equal(h.uniforms.uHairVolumeBlend.value, 0);
  }
  f.mesh.geometry.attributes.position.array.fill(0);
  assert.equal(createMiniHairLighting({ id: 'mini-cyrene', ...f }).getState().enabled, false); cleanup(f);
});
