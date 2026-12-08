import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { Bone, BufferGeometry, Group, Quaternion, ShaderLib, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ATTENTION_RIGS } from '../../src/animation/attention-controller.js';
import { createCyreneForm } from '../../src/characters/cyrene-form.js';
import { CYRENE_TECHNIQUE_HEADPIECES_SHA256, CYRENE_WAIST_ASSETS, RUNTIME_ASSETS } from '../../src/resources/runtime-assets.js';

const mounts = ['Skirt_JNT', 'Spine1_M', 'Ribbon_JNT', 'Spine2_M', 'RibbonShortL_a_00_JNT', 'RibbonShortR_a_00_JNT'];
const mountParents = ['Root_M', 'Root_M', 'Skirt_JNT', 'Spine1_M', 'Ribbon_JNT', 'Ribbon_JNT'];

function setup(load, options = {}) {
  const rig = ATTENTION_RIGS.cyrene;
  const root = new Group(), neck = new Bone(), head = new Bone();
  neck.name = rig.parent;
  head.name = rig.head;
  root.add(neck);
  neck.add(head);
  const form = createCyreneForm({
    root, modelSha256: rig.sha256, normalTop: 1,
    fetchBytes: async () => assert.fail('Unexpected asset request'),
    baseUrl: 'http://localhost/', ...options,
  }, load);
  return { form, head, root };
}

function pieces() {
  return {
    anchor: new Group(), headroom: 0.2, frames: [], samples: [], passes: [], releases: 0, attaches: 0,
    attachWaist() { this.attaches++; },
    advance(dt) { this.frames.push(dt); },
    setStaticSample(seconds) { this.samples.push(seconds); },
    setRenderPass(pass, emission) { this.passes.push([pass, emission]); },
    dispose() { this.releases++; this.anchor.removeFromParent(); },
  };
}

// Zero-filled glTF accessors exercise the real sidecar loader and visibility
// logic without requiring private geometry or a browser image decoder.
function headpieceFixture() {
  const attributes = { POSITION: 0, NORMAL: 0, TANGENT: 1, COLOR_0: 1, JOINTS_0: 2, WEIGHTS_0: 1, TEXCOORD_1: 3 };
  return new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: 'HeadpiecesAnchor', children: [1, 2, 3] }, { name: 'Joint' },
      { name: 'Effect_03', mesh: 0, skin: 0 }, { name: 'Effect_04', mesh: 0, skin: 0 }],
    meshes: [{ primitives: [{ attributes }] }], skins: [{ joints: [1] }],
    accessors: [
      { componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] },
      { componentType: 5126, count: 3, type: 'VEC4' },
      { componentType: 5123, count: 3, type: 'VEC4' },
      { componentType: 5126, count: 3, type: 'VEC2' },
    ],
    animations: [{ name: 'Headpieces_StandBy_Fly', channels: [], samplers: [] }],
  })).buffer;
}

function waistFixture() {
  const nodes = [{ name: 'WaistVeilAnchor', children: [] }];
  const indices = new Map([['Root_M', 0]]);
  function add(name, parent) {
    const index = nodes.length;
    indices.set(name, index);
    nodes.push({ name });
    (nodes[indices.get(parent)].children ??= []).push(index);
  }
  mounts.forEach((name, i) => add(name, mountParents[i]));
  for (const side of ['L', 'R']) {
    for (const [length, count] of [['Long', 8], ['Short', 7]]) {
      const prefix = 'Ribbon' + length + side;
      for (let i = length === 'Long' ? 0 : 1; i < count; i++) {
        add(prefix + '_a_0' + i + '_JNT', i ? prefix + '_a_0' + (i - 1) + '_JNT' : 'Ribbon_JNT');
      }
      if (length === 'Short') add(prefix + '_b_00_JNT', prefix + '_a_02_JNT');
    }
  }
  const joints = nodes.slice(1).map((_, i) => i + 1);
  nodes[0].children.push(nodes.length);
  nodes.push({ name: 'Effect_02', mesh: 0, skin: 0 });
  // All 36 joints share two synthetic TRS keys. X = time lets the test
  // distinguish live mounts from flight animation, including at held frames.
  const binary = Buffer.from(new Float32Array([
    0, 2,  // seconds
    0, 0, 0, 2, 0, 0,  // translation
    0, 0, 0, 1, 0, 0, 0, 1,  // rotation
    1, 1, 1, 1, 1, 1,  // scale
  ]).buffer);
  const paths = ['translation', 'rotation', 'scale'];
  const doc = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2, TEXCOORD_0: 3, TEXCOORD_1: 3 } }] }],
    skins: [{ joints }],
    buffers: [{ byteLength: binary.length }], bufferViews: [{ buffer: 0, byteLength: binary.length }],
    accessors: [
      { componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] },
      { componentType: 5123, count: 3, type: 'VEC4' },
      { componentType: 5126, count: 3, type: 'VEC4' },
      { componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [2] },
      ...[8, 32, 64].map((byteOffset, i) => ({
        bufferView: 0, componentType: 5126, count: 2, type: i === 1 ? 'VEC4' : 'VEC3', byteOffset,
      })),
    ],
    animations: [{ name: 'WaistVeil_StandBy_Fly',
      samplers: paths.map((_, i) => ({ input: 4, output: 5 + i })),
      channels: joints.flatMap(node => paths.map((path, sampler) => ({ sampler, target: { node, path } }))),
    }],
  };
  const json = Buffer.from(JSON.stringify(doc)), size = Math.ceil(json.length / 4) * 4;
  const glb = Buffer.alloc(28 + size + binary.length, 0x20);
  [0x46546c67, 2, glb.length, size, 0x4e4f534a].forEach((value, i) => glb.writeUInt32LE(value, i * 4));
  json.copy(glb, 20);
  glb.writeUInt32LE(binary.length, 20 + size);
  glb.writeUInt32LE(0x004e4942, 24 + size);
  binary.copy(glb, 28 + size);
  return glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length);
}

function setupTechnique(t, { fetch, decode, ...options } = {}) {
  const original = globalThis.createImageBitmap;
  const closed = [], requests = [], signals = [];
  globalThis.createImageBitmap = async () => {
    await decode?.();
    return { close() { closed.push(this); } };
  };
  t.after(() => {
    if (original === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = original;
  });
  const { form, head, root } = setup(undefined, {
    async fetchBytes(url, signal, hash) {
      signal.throwIfAborted();
      requests.push([url.pathname, hash]);
      signals.push(signal);
      await fetch?.(url.pathname);
      if (url.pathname === RUNTIME_ASSETS.technique) return headpieceFixture();
      if (url.pathname === CYRENE_WAIST_ASSETS.mesh.url) return waistFixture();
      return new ArrayBuffer(1);
    },
    ...options,
  });
  t.after(() => form.dispose());
  const body = new Bone();
  body.name = 'Root_M';
  root.add(body);
  const live = mounts.map((name, i) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(i + 1, 2, 3);
    body.getObjectByName(mountParents[i]).add(bone);
    return bone;
  });
  return { form, head, body, live, requests, closed, signals };
}

test('pass visibility preserves the sequin subtree and updates held technique materials immediately', async t => {
  const { form, head, body, requests } = setupTechnique(t);
  assert.equal(await form.setForm('technique'), true, form.getState().cyreneFormError);
  assert.deepEqual(requests.slice(0, 2), [
    [RUNTIME_ASSETS.technique, CYRENE_TECHNIQUE_HEADPIECES_SHA256],
    [CYRENE_WAIST_ASSETS.mesh.url, CYRENE_WAIST_ASSETS.mesh.sha256],
  ]);
  const anchor = head.getObjectByName('HeadpiecesAnchor');
  const waist = body.getObjectByName('WaistVeilAnchor'), ribbon = waist.getObjectByName('Effect_02');
  assert.equal(waist.parent, body);
  const halo = anchor.getObjectByName('Effect_03'), veil = anchor.getObjectByName('Effect_04');
  const sequins = veil.getObjectByName('VeilSequins');
  const [ring, cloth, tail] = [halo, veil, ribbon].map(mesh => {
    const shader = { ...ShaderLib.basic, uniforms: {} };
    mesh.material.onBeforeCompile(shader);
    return shader.uniforms;
  });
  function check(anchorVisible, surfaceVisible) {
    assert.equal(anchor.visible, anchorVisible);
    assert.equal(halo.visible, surfaceVisible);
    assert.equal(veil.material.visible, surfaceVisible);
    assert.equal(waist.visible, surfaceVisible);
    assert.equal(ribbon.material.visible, surfaceVisible);
    assert.equal(veil.visible, true);
    assert.equal(sequins.parent, veil);
    assert.equal(sequins.visible, true);
  }
  check(true, true);
  assert.equal(form.setStaticSample(1.45), true);
  form.setRenderPass('emission'); check(true, true);
  assert.equal(ring.uEmissionPass.value, 1);
  assert.equal(cloth.uEmissionPass.value, 1);
  assert.equal(tail.uEmissionPass.value, 1);
  form.setRenderPass('diffusion'); check(false, false);
  form.setRenderPass('emission', false); check(true, false);
  form.setRenderPass('beauty'); check(true, true);
  assert.equal(ring.uHaloBrightCore.value, 1);
  assert.equal(cloth.uVeilEmission.value, 0);
  form.setRenderPass('emission'); check(true, false);
  form.setRenderPass('beauty', true); check(true, true);
  assert.equal(ring.uHaloBrightCore.value, 1.15);
  assert.equal(cloth.uEmissionPass.value, 0);
  assert.equal(tail.uEmissionPass.value, 0);
  assert.equal(tail.uSeconds.value, 1.45);
  assert.equal(form.getState().cyreneFormSampleTime, 1.45);
  await form.setForm('normal'); check(false, false);
  assert.equal(form.getState().cyreneFormSampleTime, undefined);
  form.setRenderPass('emission', false); check(false, false);
  await form.setForm('technique'); check(true, false);
  form.advance(.25);
  assert.equal(form.setStaticSample(1.45), true);
  assert.equal(tail.uSeconds.value, 1.45);
  assert.equal(body.getObjectByName('WaistVeilAnchor'), waist);
  assert.equal(head.getObjectByName('HeadpiecesAnchor'), anchor);
  form.setRenderPass('emission', true); check(true, true);
  assert.equal(requests.length, 9);
});

test('six live mounts follow at zero delta while the thirty ribbons and glints share the held clock', async t => {
  const { form, head, body, live, closed } = setupTechnique(t);
  assert.equal(await form.setForm('technique'), true, form.getState().cyreneFormError);
  const anchor = body.getObjectByName('WaistVeilAnchor');
  const mesh = anchor.getObjectByName('Effect_02');
  const shader = { ...ShaderLib.basic, uniforms: {} };
  mesh.material.onBeforeCompile(shader);
  const mountsInSkin = live.map(bone => mesh.skeleton.getBoneByName(bone.name));
  const ribbons = mesh.skeleton.bones.filter(bone => !mountsInSkin.includes(bone));
  assert.equal(ribbons.length, 30);
  function check(time) {
    assert.ok(Math.abs(shader.uniforms.uSeconds.value - time) < 1e-6);
    const sample = new Vector3(time, 0, 0);
    for (const bone of ribbons) {
      const index = /^RibbonLong[LR]_a_0([0-7])_JNT$/u.exec(bone.name)?.[1];
      const gap = Math.hypot(.020, .032);
      const shift = index === '1' ? gap : ['3', '4', '5'].includes(index) ? gap / 3 : 0;
      assert.ok(Math.abs(bone.position.distanceTo(sample) - shift) < 1e-6, bone.name);
    }
    live.forEach((bone, i) => {
      const copy = mountsInSkin[i];
      assert.notEqual(copy, bone);
      assert.ok(copy.position.equals(bone.position) && copy.quaternion.equals(bone.quaternion) && copy.scale.equals(bone.scale));
    });
  }
  check(0);
  form.advance(.25); check(.25);
  form.setStaticSample(1.45); check(1.45);
  for (const bone of live) {
    bone.position.y += .4;
    bone.rotateX(.1);
    bone.scale.setScalar(.9);
  }
  form.advance(.4); check(1.45);
  form.setStaticSample(null);
  form.advance(.2); check(1.65);
  await form.setForm('normal');
  form.advance(.1); check(1.65);
  await form.setForm('technique');
  form.advance(.1); check(1.75);
  const releases = [mesh.geometry, mesh.material, mesh.skeleton].map(item => t.mock.method(item, 'dispose'));
  form.useFallback('shader');
  form.dispose();
  assert.equal(anchor.parent, null);
  assert.equal(head.children.length, 0);
  assert.deepEqual(releases.map(release => release.mock.callCount()), [1, 1, 1]);
  assert.equal(closed.length, 7);
  assert.equal(new Set(closed).size, 7);
});

test('long ribbon roots retain flight orientation through live yaw and repeated samples never accumulate clearance', async t => {
  const { form, body, live } = setupTechnique(t);
  assert.equal(await form.setForm('technique'), true, form.getState().cyreneFormError);
  const anchor = body.getObjectByName('WaistVeilAnchor');
  const chains = ['L', 'R'].map(side => Array.from({ length: 8 }, (_, i) =>
    anchor.getObjectByName('RibbonLong' + side + '_a_0' + i + '_JNT')));
  const sample = 1.45, original = new Vector3(sample, 0, 0);
  form.setStaticSample(sample);
  const orientations = chains.map(([bone]) => bone.getWorldQuaternion(new Quaternion()));
  const mount = live.find(bone => bone.name === 'Ribbon_JNT');
  body.rotateX(.18);
  mount.rotateY(.67);
  const transforms = bones => bones.map(bone => [bone.position.toArray(), bone.quaternion.toArray(), bone.scale.toArray()]);
  const standing = transforms([body, ...live]);
  form.advance(0);
  for (const [side, chain] of chains.entries()) {
    const root = chain[0];
    assert.equal(root.parent.name, 'Ribbon_JNT');
    assert.ok(root.getWorldQuaternion(new Quaternion()).angleTo(orientations[side]) < 1e-6);
    assert.ok(root.position.distanceTo(original) < 1e-6);
    // Sum local deviations in actor space, checking the signed gap at each joint.
    const gap = new Vector3();
    for (const [i, bone] of chain.entries()) {
      const parentRotation = bone.parent.getWorldQuaternion(new Quaternion());
      gap.add(bone.position.clone().sub(original).applyQuaternion(parentRotation));
      const weight = [0, 1, 1, 2 / 3, 1 / 3, 0, 0, 0][i];
      const expected = new Vector3(side ? -.020 : .020, 0, -.032).multiplyScalar(weight);
      assert.ok(gap.distanceTo(expected) < 1e-6, bone.name);
    }
  }
  const held = transforms(chains.flat());
  for (let i = 0; i < 3; i++) {
    form.advance(0);
    assert.deepEqual(transforms(chains.flat()), held);
    form.setStaticSample(sample);
    assert.deepEqual(transforms(chains.flat()), held);
  }
  assert.deepEqual(transforms([body, ...live]), standing);
});

test('a missing waist mount releases both sidecars without leaving partial headpieces', async t => {
  const { form, head, body, live, closed } = setupTechnique(t);
  live[0].removeFromParent();
  assert.equal(await form.setForm('technique'), false);
  assert.match(form.getState().cyreneFormError, /Skirt_JNT/u);
  assert.equal(head.children.length, 0);
  assert.equal(body.getObjectByName('WaistVeilAnchor'), undefined);
  assert.equal(closed.length, 7);
  body.add(live[0]);
  assert.equal(await form.setForm('technique'), true, form.getState().cyreneFormError);
  assert.equal(body.getObjectByName('WaistVeilAnchor').parent, body);
  form.dispose();
  assert.equal(closed.length, 14);
});

test('a technique sample holds both clocks, then resumes explicitly or on returning from normal', async () => {
  const loaded = pieces();
  const { form } = setup(async () => loaded);
  assert.equal(form.setStaticSample(.85), false);
  assert.equal(await form.setForm('normal'), true);
  assert.equal(await form.setForm('technique'), true);
  for (const value of [-1, NaN, Infinity, Number.MAX_VALUE, '0.85', undefined])
    assert.equal(form.setStaticSample(value), false);
  form.advance(.1);
  assert.equal(form.setStaticSample(.85), true);
  assert.equal(form.getState().cyreneFormSampleTime, .85);
  form.advance(.2);
  assert.equal(form.setStaticSample(-1), false);
  form.advance(.3);
  assert.equal(form.setStaticSample(null), true);
  assert.equal(form.getState().cyreneFormSampleTime, undefined);
  form.advance(.4);
  assert.equal(form.setStaticSample(0), true);
  assert.equal(form.getState().cyreneFormSampleTime, 0);
  form.advance(.5);
  await form.setForm('normal');
  assert.equal(form.getState().cyreneFormSampleTime, undefined);
  assert.equal(form.setStaticSample(.5), false);
  await form.setForm('technique');
  form.advance(.6);
  assert.deepEqual(loaded.samples, [.85, 0]);
  assert.deepEqual(loaded.frames, [.1, 0, 0, .4, 0, .6]);
  form.useFallback('shader');
  assert.equal(form.setStaticSample(.85), false);
  form.dispose();
  assert.equal(form.setStaticSample(null), false);
});

test('only a verified adult head can load the form and the default requests no files', async t => {
  for (const options of [{ modelSha256: 'other' }, { root: new Group() }]) {
    const { form } = setup(undefined, options);
    assert.equal(form.available, false);
    assert.equal(await form.setForm('technique'), false);
    assert.equal(form.getState().cyreneFormError, null);
  }
  const { form, requests: files } = setupTechnique(t, { fetch() { throw new Error('SHA256 mismatch'); } });
  assert.equal(form.available, true);
  assert.deepEqual(files, []);
  assert.deepEqual(form.getState(), { cyreneForm: 'normal', cyreneFormLoading: false, cyreneFormError: null });
  assert.equal(await form.setForm('other'), false);
  assert.equal(await form.setForm('technique'), false);
  assert.equal(files.length, 9);
  assert.deepEqual(files[0], [RUNTIME_ASSETS.technique, CYRENE_TECHNIQUE_HEADPIECES_SHA256]);
  assert.match(form.getState().cyreneFormError, /SHA256 mismatch/u);
  assert.equal(form.available, true);
});

test('both parsers and all seven decoders run concurrently and attach as one pair', async t => {
  const network = Promise.withResolvers(), parsing = Promise.withResolvers(), decoding = Promise.withResolvers();
  const parse = GLTFLoader.prototype.parseAsync;
  const parsers = t.mock.method(GLTFLoader.prototype, 'parseAsync', async function (...args) {
    await parsing.promise;
    return parse.apply(this, args);
  });
  const decode = t.mock.fn(() => decoding.promise);
  const { form, requests, head, body } = setupTechnique(t, { fetch: () => network.promise, decode });
  const pending = form.setForm('technique');
  await setImmediate();
  assert.equal(new Set(requests.map(([path]) => path)).size, 9);
  assert.equal(parsers.mock.callCount(), 0);
  network.resolve();
  await setImmediate();
  assert.equal(parsers.mock.callCount(), 2);
  assert.equal(decode.mock.callCount(), 7);
  parsing.resolve();
  await setImmediate();
  assert.equal(head.children.length, 0);
  assert.equal(body.getObjectByName('WaistVeilAnchor'), undefined);
  decoding.resolve();
  assert.equal(await pending, true, form.getState().cyreneFormError);
  assert.equal(head.children.length, 1);
  assert.equal(body.getObjectByName('WaistVeilAnchor').parent, body);
});

test('a failing parser closes completed materials and a late sibling parser releases its geometry', async t => {
  const failure = Promise.withResolvers(), late = Promise.withResolvers();
  const parse = GLTFLoader.prototype.parseAsync;
  const released = t.mock.method(BufferGeometry.prototype, 'dispose');
  let lateMesh;
  t.mock.method(GLTFLoader.prototype, 'parseAsync', async function (bytes, base) {
    if (base.includes('cyrene-technique-v1')) return failure.promise;
    await late.promise;
    const gltf = await parse.call(this, bytes, base);
    lateMesh = gltf.scene.getObjectByName('Effect_02');
    return gltf;
  });
  const { form, head, body, signals, closed } = setupTechnique(t);
  const request = form.setForm('technique');
  await setImmediate();
  failure.reject(new Error('head parse failed'));
  assert.equal(await request, false);
  assert.match(form.getState().cyreneFormError, /head parse failed/u);
  assert.ok(signals.every(signal => signal.aborted));
  assert.equal(closed.length, 7);
  assert.equal(released.mock.callCount(), 0);
  late.resolve();
  await setImmediate();
  assert.equal(released.mock.calls.filter(call => call.this === lateMesh.geometry).length, 1);
  assert.equal(head.children.length, 0);
  assert.equal(body.getObjectByName('WaistVeilAnchor'), undefined);
  assert.equal(closed.length, 7);
});

test('cancelling a stalled waist fetch frees finished resources before the next load starts', async t => {
  const network = Promise.withResolvers();
  let stall = true;
  const { form, head, body, closed, signals } = setupTechnique(t, {
    fetch(path) { if (stall && path === CYRENE_WAIST_ASSETS.mesh.url) return network.promise; },
  });
  const released = t.mock.method(BufferGeometry.prototype, 'dispose');
  const pending = form.setForm('technique');
  await setImmediate();
  assert.equal(signals.length, 9);
  assert.equal(await form.setForm('normal'), true);
  assert.equal(await pending, false);
  assert.ok(signals.every(signal => signal.aborted));
  assert.equal(released.mock.callCount(), 1);
  assert.equal(closed.length, 7);
  stall = false;
  assert.equal(await form.setForm('technique'), true, form.getState().cyreneFormError);
  const waist = body.getObjectByName('WaistVeilAnchor');
  network.resolve();
  await setImmediate();
  assert.equal(head.children.length, 1);
  assert.equal(body.getObjectByName('WaistVeilAnchor'), waist);
  assert.equal(waist.parent, body);
  assert.equal(released.mock.callCount(), 1);
  assert.equal(closed.length, 7);
  form.dispose();
  assert.equal(closed.length, 14);
});

for (const failure of ['decoder failure', 'cancellation', 'timeout']) {
  test(failure + ' releases parsed sidecars and closes late image results exactly once', async t => {
    const late = Promise.withResolvers(), rejected = Promise.withResolvers();
    const released = t.mock.method(BufferGeometry.prototype, 'dispose');
    let count = 0;
    const { form, head, body, closed, signals } = setupTechnique(t, {
      timeoutMs: failure === 'timeout' ? 100 : 5000,
      decode() {
        if (++count === 1) return late.promise;
        if (count === 2 && failure === 'decoder failure') return rejected.promise;
      },
    });
    const request = form.setForm('technique');
    await setImmediate();
    assert.equal(count, 7);
    if (failure === 'decoder failure') rejected.reject(new Error('bad atlas'));
    if (failure === 'cancellation') await form.setForm('normal');
    assert.equal(await request, false);
    if (failure === 'decoder failure') assert.match(form.getState().cyreneFormError, /bad atlas/u);
    if (failure === 'timeout') assert.match(form.getState().cyreneFormError, /timed out/u);
    if (failure === 'cancellation') assert.equal(form.getState().cyreneFormError, null);
    assert.ok(signals.every(signal => signal.aborted));
    assert.equal(released.mock.callCount(), 2);
    assert.equal(closed.length, failure === 'decoder failure' ? 5 : 6);
    late.resolve();
    await setImmediate();
    assert.equal(new Set(closed).size, failure === 'decoder failure' ? 6 : 7);
    assert.equal(closed.length, new Set(closed).size);
    assert.equal(released.mock.callCount(), 2);
    assert.equal(head.children.length, 0);
    assert.equal(body.getObjectByName('WaistVeilAnchor'), undefined);
  });
}

test('concurrent requests share a load, respect the context gate and reuse hidden pieces', async () => {
  const loaded = pieces(), gate = Promise.withResolvers(), waiting = Promise.withResolvers();
  let loads = 0;
  const { form, head } = setup(async () => { loads++; return loaded; }, {
    beforeMaterials: async () => { waiting.resolve(); await gate.promise; },
  });
  const first = form.setForm('technique'), second = form.setForm('technique');
  await waiting.promise;
  assert.equal(form.getState().cyreneFormLoading, true);
  assert.equal(head.children.length, 0);
  assert.equal(loaded.attaches, 0);
  form.setRenderPass('emission', false);
  gate.resolve();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(loaded.anchor.parent, head);
  assert.equal(form.headroom, loaded.headroom);
  form.advance(0.1);
  await form.setForm('normal');
  form.advance(1);
  assert.equal(form.headroom, 0);
  await form.setForm('technique');
  assert.deepEqual(loaded.frames, [0.1]);
  assert.deepEqual(loaded.passes, [['emission', false], [null, false], ['emission', false]]);
  assert.equal(loads, 1);
  assert.equal(loaded.attaches, 1);
  assert.equal(form.useFallback('Shader compile error'), true);
  assert.equal(form.available, false);
  assert.equal(form.getState().cyreneForm, 'normal');
  assert.match(form.getState().cyreneFormError, /Shader compile error/u);
  assert.equal(form.headroom, 0);
  assert.equal(await form.setForm('normal'), true);
  assert.equal(await form.setForm('technique'), false);
  assert.equal(form.useFallback('second fault'), false);
  form.dispose();
  assert.equal(head.children.length, 0);
  assert.equal(loaded.releases, 1);
});

test('cancelling, falling back or disposing during a context wait releases late pieces', async () => {
  for (const action of ['normal', 'fallback', 'dispose']) {
    const gate = Promise.withResolvers(), waiting = Promise.withResolvers(), loaded = pieces();
    const { form, head } = setup(async () => loaded, {
      beforeMaterials: async signal => { waiting.resolve(signal); await gate.promise; },
    });
    const request = form.setForm('technique');
    const signal = await waiting.promise;
    if (action === 'normal') await form.setForm('normal');
    if (action === 'fallback') form.useFallback('shader');
    if (action === 'dispose') form.dispose();
    assert.equal(signal.aborted, true);
    assert.equal(await request, false);
    assert.equal(form.getState().cyreneFormLoading, false);
    assert.equal(form.getState().cyreneForm, 'normal');
    assert.equal(loaded.releases, 1);
    gate.resolve();
    await setImmediate();
    assert.equal(loaded.releases, 1);
    assert.equal(loaded.attaches, 0);
    assert.equal(head.children.length, 0);
    assert.equal(form.available, action === 'normal');
    form.dispose();
  }
});

test('a timed out or failed sidecar can be retried and late work cannot reclaim the new form', async () => {
  const gate = Promise.withResolvers(), late = pieces(), ready = pieces();
  let loads = 0;
  const { form, head } = setup(async () => {
    loads++;
    if (loads === 1) { await gate.promise; return late; }
    if (loads === 2) throw new Error('network down');
    return ready;
  }, { timeoutMs: 20 });
  assert.equal(await form.setForm('technique'), false);
  assert.match(form.getState().cyreneFormError, /timed out/u);
  form.setRenderPass('beauty', false);
  assert.equal(await form.setForm('technique'), false);
  assert.match(form.getState().cyreneFormError, /network down/u);
  form.setRenderPass('emission');
  assert.equal(await form.setForm('technique'), true);
  gate.resolve();
  await setImmediate();
  assert.equal(ready.anchor.parent, head);
  assert.deepEqual(ready.passes, [['emission', false]]);
  assert.equal(form.getState().cyreneFormError, null);
  assert.equal(late.releases, 1);
  assert.equal(late.attaches, 0);
  assert.equal(ready.attaches, 1);
  assert.equal(ready.releases, 0);
  form.dispose();
  form.dispose();
  assert.equal(ready.releases, 1);
  assert.equal(form.headroom, 0);
  assert.equal(await form.setForm('normal'), false);
});
