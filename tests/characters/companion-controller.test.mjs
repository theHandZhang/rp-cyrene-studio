import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCompanionController } from '../../src/characters/companion-controller.js';
import { sha256Bytes } from '../../src/resources/hair-outline-source.js';

const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
const hash = await sha256Bytes(bytes);
const definition = { schemaVersion: 1, id: 'mem', model: 'model.glb', modelSha256: hash,
  expressions: [{ id: 'neutral', label: '默认', weights: {} }], blink: null,
  actions: [{ id: 'idle', label: '待机', clip: 'idle', loop: true }] };
const json = value => new Response(JSON.stringify(value), { status: 200 });
const defer = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function setup(overrides = {}) {
  const scene = new THREE.Scene(), baseline = new THREE.Group(); baseline.name = 'adult'; scene.add(baseline);
  let allocations = 0, released = 0;
  const parseModel = async () => {
    allocations++;
    const root = new THREE.Group(), bone = new THREE.Bone(); bone.name = 'body'; root.add(bone);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(.3, .5, .2), new THREE.MeshBasicMaterial({ color: 0xffcccc })); root.add(mesh);
    mesh.geometry.addEventListener('dispose', () => released++);
    return { gltf: { scene: root, animations: [new THREE.AnimationClip('idle', 1, [new THREE.QuaternionKeyframeTrack(`${bone.uuid}.quaternion`, [0, 1], [0, 0, 0, 1, 0, .1, 0, .995])])] } };
  };
  const fetchImpl = async address => address.endsWith('manifest.json') ? json(definition) : new Response(bytes);
  const controller = createCompanionController({ scene, avatarFeet: [0, 0, 0], bodyHeight: 1.7, baseUrl: 'http://localhost/', parseModel, fetchImpl, ...overrides });
  return { scene, baseline, controller, parseModel, stats: () => ({ allocations, released }) };
}
test('companions default off without traversing or modifying the adult avatar', () => {
  const { controller, scene, baseline } = setup();
  assert.equal(controller.getState().mem.status, 'off'); assert.equal(scene.children.length, 1); assert.equal(scene.children[0], baseline);
  assert.equal(controller.setExpression('mem', 'neutral'), false); assert.equal(controller.setAction('mem', 'idle'), false);
  controller.dispose(); assert.equal(scene.children[0], baseline);
});
test('load/unload owns resources once and leaves original actor intact', async () => {
  const { controller, scene, baseline, stats } = setup();
  assert.equal(await controller.setEnabled('mem', true), true); assert.equal(scene.children.length, 2);
  assert.equal(controller.getState().mem.status, 'ready'); assert.equal(controller.setExpression('mem', 'neutral'), true);
  assert.equal(controller.setAction('mem', 'missing'), false);
  const group = scene.children[1], mesh = group.children[0].children.find(n => n.isMesh);
  controller.setRenderPass('emission'); assert.equal(mesh.material.color.getHex(), 0); assert.equal(mesh.material.stencilRef, 0);
  controller.setRenderPass('beauty'); assert.notEqual(mesh.material.color.getHex(), 0);
  assert.equal(await controller.setEnabled('mem', true), true); assert.equal(stats().allocations, 1);
  assert.equal(await controller.setEnabled('mem', false), true); controller.dispose(); controller.dispose();
  assert.equal(scene.children.length, 1); assert.equal(scene.children[0], baseline); assert.equal(stats().released, 1);
});
test('transparent companion parts composite after brow overlay without becoming opaque', async () => {
  const base = setup();
  const { controller, scene } = setup({ parseModel: async (...args) => {
    const result = await base.parseModel(...args);
    result.gltf.scene.traverse(node => { if (node.isMesh) { node.material.transparent = true; node.material.opacity = .1; node.material.depthWrite = false; } });
    return result;
  } });
  assert.equal(await controller.setEnabled('mem', true), true);
  const mesh = scene.children[1].children[0].children.find(node => node.isMesh);
  assert.ok(mesh.renderOrder > 30); assert.equal(mesh.material.transparent, true);
  assert.equal(mesh.material.opacity, .1); assert.equal(mesh.material.depthWrite, false);
  controller.setRenderPass('emission'); assert.equal(mesh.material.color.getHex(), 0); assert.equal(mesh.material.opacity, .1); assert.equal(mesh.material.depthWrite, false);
  controller.dispose();
});

test('bad manifest/hash/missing motions fail locally without removing original actor', async () => {
  for (const bad of [{ ...definition, id: 'wrong' }, { ...definition, modelSha256: 'f'.repeat(64) }, { ...definition, actions: [{ id: 'idle', label: '待机', clip: 'missing', loop: true }] }]) {
    const { controller, scene, stats } = setup({ fetchImpl: async address => address.endsWith('manifest.json') ? json(bad) : new Response(bytes) });
    assert.equal(await controller.setEnabled('mem', true), false); assert.equal(controller.getState().mem.status, 'error'); assert.equal(scene.children.length, 1);
    controller.dispose(); assert.equal(stats().allocations, stats().released);
  }
});
test('late model parse after toggle-off disposes without attaching or reviving state', async () => {
  const pending = defer(), began = defer();
  const base = setup();
  const { controller, scene } = setup({ parseModel: async (...args) => { const result = await base.parseModel(...args); began.resolve(); await pending.promise; return result; } });
  const load = controller.setEnabled('mem', true); await began.promise;
  await controller.setEnabled('mem', false); pending.resolve(); assert.equal(await load, false);
  assert.equal(scene.children.length, 1); assert.equal(controller.getState().mem.status, 'off'); assert.equal(base.stats().released, 1);
});
test('newer selection wins and dispose rejects later controls', async () => {
  const gate = defer(), began = defer(), base = setup(); let count = 0;
  const { controller, scene } = setup({ parseModel: async (...args) => { const result = await base.parseModel(...args); if (++count === 1) { began.resolve(); await gate.promise; } return result; } });
  const old = controller.setEnabled('mem', true); await began.promise; await controller.setEnabled('mem', false);
  assert.equal(await controller.setEnabled('mem', true), true); gate.resolve(); assert.equal(await old, false); assert.equal(scene.children.length, 2);
  controller.dispose(); assert.equal(base.stats().released, 2); assert.equal(await controller.setEnabled('mem', true), false); assert.equal(controller.setAutoBlink('mem', true), false);
});
