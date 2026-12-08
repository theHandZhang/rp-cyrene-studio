import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createMiniSkirtClearance, MINI_SKIRT_MODEL_SHA256 } from '../../src/animation/mini-skirt-clearance.js';
import { bindCompanionMotions, createCompanionAnimator } from '../../src/animation/companion-animation.js';

const asset = new URL('../../public/assets/companions-v1/mini-cyrene/model.glb', import.meta.url);
let available = true;
try { await access(asset); } catch { available = false; }
let original, library;
async function fixture() {
  if (!original) {
    const bytes = await readFile(asset);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), MINI_SKIRT_MODEL_SHA256);
    const length = bytes.readUInt32LE(12), json = JSON.parse(bytes.subarray(20, 20 + length));
    const offset = 20 + length, bin = bytes.subarray(offset + 8, offset + 8 + bytes.readUInt32LE(offset));
    // No raster/DOM/GL work is needed to test real bind matrices and source geometry.
    // Texture references are stripped IN MEMORY only; GLB on disk is never written.
    for (const mesh of json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
    delete json.materials; delete json.images; delete json.textures; delete json.samplers;
    let encoded = Buffer.from(JSON.stringify(json)); encoded = Buffer.concat([encoded, Buffer.alloc((4 - encoded.length % 4) % 4, 32)]);
    const data = Buffer.alloc(28 + encoded.length + bin.length);
    data.writeUInt32LE(0x46546c67, 0); data.writeUInt32LE(2, 4); data.writeUInt32LE(data.length, 8);
    data.writeUInt32LE(encoded.length, 12); data.writeUInt32LE(0x4e4f534a, 16); encoded.copy(data, 20);
    data.writeUInt32LE(bin.length, 20 + encoded.length); data.writeUInt32LE(0x004e4942, 24 + encoded.length); bin.copy(data, 28 + encoded.length);
    original = (await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')).scene;
    library = JSON.parse(await readFile(new URL('../../public/assets/companions-v1/mini-cyrene/motions.json', import.meta.url), 'utf8'));
  }
  const root = clone(original), bones = new Map(), meshes = [];
  root.traverse(node => { if (node.isBone) bones.set(node.userData.name || node.name, node); if (node.isSkinnedMesh) meshes.push(node); });
  const clips = bindCompanionMotions(root, library, MINI_SKIRT_MODEL_SHA256);
  const correction = createMiniSkirtClearance({ root, clips, modelSha256: MINI_SKIRT_MODEL_SHA256 });
  assert.equal(correction.getState().available, true, correction.getState().reason);
  const mixer = new THREE.AnimationMixer(root);
  function pose(name, time) { correction.restore(); mixer.stopAllAction(); const action = mixer.clipAction(clips.find(c => c.name === name)).reset(); action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play(); mixer.setTime(time); root.updateMatrixWorld(true); }
  return { root, bones, meshes, clips, correction, mixer, pose };
}
const real = { skip: available ? false : 'Private mini-Cyrene GLB is not part of the source repository' };
const poseSnapshot = bones => Object.fromEntries([...bones].map(([name, bone]) => [name, [...bone.position.toArray(), ...bone.quaternion.toArray(), ...bone.scale.toArray()]]));
const OWNED_NAMES = new Set([...Array.from({ length: 16 }, (_, i) => `裙_0_${i}`), ...Array.from({ length: 13 }, (_, i) => `外套_0_${i + 2}`)]);
const roots = bones => [...bones].filter(([name]) => OWNED_NAMES.has(name)).map(([name, bone]) => [name, bone.quaternion.toArray()]);
function sourceGeometryHash(meshes) {
  const digest = createHash('sha256');
  for (const mesh of meshes) for (const attr of [mesh.geometry.index, ...Object.values(mesh.geometry.attributes), ...Object.values(mesh.geometry.morphAttributes).flat()]) {
    if (attr) digest.update(Buffer.from(attr.array.buffer, attr.array.byteOffset, attr.array.byteLength));
  }
  return digest.digest('hex');
}
// Independent actual triangle-overlap oracle: it uses rendered LBS vertices, never
// correction capsule state/angles. Open hem/slit regions without a triangle are NOT
// counted as clipping. Positive Z is the source's independently verified front.
function frontPenetration(meshes) {
  const body = meshes[10], cloth = meshes[25], index = cloth.geometry.index;
  const posed = (mesh, i) => mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).toArray();
  const clothPoints = Array.from({ length: cloth.geometry.attributes.position.count }, (_, i) => posed(cloth, i));
  const weighted = (mesh, i, expression) => Array.from({ length: 4 }, (_, j) => {
    const bone = mesh.skeleton.bones[mesh.geometry.attributes.skinIndex.getComponent(i, j)];
    return mesh.geometry.attributes.skinWeight.getComponent(i, j) > .05 && expression.test(bone.userData.name || bone.name);
  }).some(Boolean);
  const triangles = [];
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!ids.some(id => weighted(cloth, id, /^裙_/))) continue;
    const points = ids.map(id => clothPoints[id]), [a, b, c] = points;
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (d > 1e-12) triangles.push({ points, d, minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])), minY: Math.min(...points.map(p => p[1])), maxY: Math.max(...points.map(p => p[1])) });
  }
  let covered = 0, penetrations = 0, maximum = 0;
  for (let i = 0; i < body.geometry.attributes.position.count; i++) {
    if (body.geometry.attributes.position.getY(i) <= .57 || !weighted(body, i, /^[左右](足D|ひざD)$/)) continue;
    const p = posed(body, i); let z = -Infinity;
    for (const t of triangles) {
      if (p[0] < t.minX || p[0] > t.maxX || p[1] < t.minY || p[1] > t.maxY) continue;
      const [a, b, c] = t.points, x = p[0] - a[0], y = p[1] - a[1];
      const u = (x * (c[1] - a[1]) - y * (c[0] - a[0])) / t.d, v = ((b[0] - a[0]) * y - (b[1] - a[1]) * x) / t.d;
      if (u < 1e-7 || v < 1e-7 || u + v > 1 - 1e-7) continue;
      z = Math.max(z, a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
    }
    if (z === -Infinity) continue;
    covered++; const depth = p[2] - z;
    if (depth > .001) { penetrations++; maximum = Math.max(maximum, depth); }
  }
  return { covered, penetrations, maximum };
}

test('unrecognized model identity fails closed before inspecting or changing any object', () => {
  let traversed = false; const root = { traverse() { traversed = true; throw new Error('must not inspect foreign model'); } };
  const correction = createMiniSkirtClearance({ root, modelSha256: '0'.repeat(64) });
  assert.equal(traversed, false); assert.equal(correction.getState().available, false);
  assert.equal(correction.update(.1), false); assert.equal(correction.setEnabled(true), false); assert.equal(correction.restore(), false);
  assert.match(correction.getState().reason, /identity/); correction.dispose(); correction.dispose();
});
test('missing source root and incomplete synthetic rig are rejected without adding bones or geometry', () => {
  const missing = createMiniSkirtClearance({ modelSha256: MINI_SKIRT_MODEL_SHA256 }); assert.equal(missing.getState().available, false);
  const root = new THREE.Group(), lower = new THREE.Bone(); lower.name = '下半身'; root.add(lower);
  const before = root.toJSON(); const correction = createMiniSkirtClearance({ root, modelSha256: MINI_SKIRT_MODEL_SHA256 });
  assert.equal(correction.getState().available, false); assert.deepEqual(root.toJSON(), before);
  assert.equal(correction.setEnabled(false), false);
});
test('real source identity, 112-bone topology and skin-derived radii are audited at construction', real, async () => {
  const { correction, bones } = await fixture(); const state = correction.getState();
  assert.equal([...bones.keys()].filter(name => /^裙_/.test(name)).length, 112);
  assert.equal(state.rootAngles.length, 16); assert.equal(state.coatAngles.length, 13); assert.equal(state.controlledRootCount, 29); assert.equal([...bones.keys()].filter(name => /^外套_/.test(name)).length, 130); assert.ok(state.rootAngles.every(row => row.angle === 0));
  assert.equal(state.profiles.length, 2);
  for (const profile of state.profiles) { assert.ok(Math.abs(profile.length - .32836222) < 1e-7); assert.ok(profile.bins.slice(2).every(bin => bin.count >= 5 && bin.radius > .035 && bin.radius < .085)); }
  correction.dispose();
});
test('all real actions clear exact front-triangle penetration without changing source geometry or other bones', real, async () => {
  const f = await fixture(), hash = sourceGeometryHash(f.meshes); let baselineFailures = 0;
  for (const clip of f.clips) for (const time of [0, .5, 1, 2.4, 2.7333333, clip.duration - .00001]) {
    f.pose(clip.name, Math.min(time, clip.duration - .00001)); const before = poseSnapshot(f.bones), uncorrected = frontPenetration(f.meshes); baselineFailures += uncorrected.penetrations > 0;
    f.correction.update(.016); const state = f.correction.getState(), after = poseSnapshot(f.bones), corrected = frontPenetration(f.meshes);
    assert.ok(corrected.covered > 80, `Missing actual skirt coverage: ${clip.name}@${time}`);
    assert.equal(corrected.penetrations, 0, `Actual triangle penetration: ${clip.name}@${time} ${JSON.stringify(corrected)}`);
    assert.ok(state.penetrationAfter < .0001); assert.equal(state.saturatedColumns.length, 0); assert.ok(state.maximumAngle < 15 * Math.PI / 180);
    for (const name of Object.keys(before)) if (!OWNED_NAMES.has(name)) assert.deepEqual(after[name], before[name], `Mutated unrelated bone ${name}`);
  }
  assert.ok(baselineFailures >= 12, 'The test must actually exercise original clipping, not just clean poses');
  assert.equal(sourceGeometryHash(f.meshes), hash, 'Geometry, weights, normals, UVs, indices or morph deltas changed');
  f.correction.dispose();
});
test('same-pose updates are deterministic and cannot accumulate skirt rotation or animation time', real, async () => {
  const f = await fixture(); f.pose('talk', 2.7333333); f.correction.update(); const first = roots(f.bones), stats = f.correction.getState(), time = f.mixer.time;
  for (let i = 0; i < 40; i++) f.correction.update(i % 2 ? 0 : .1);
  assert.deepEqual(roots(f.bones), first); assert.deepEqual(f.correction.getState(), stats); assert.equal(f.mixer.time, time); f.correction.dispose();
});
test('same-pose A/B restores exact reference rotations, truthfully measures baseline and preserves clocks/morphs', real, async () => {
  const f = await fixture(); f.pose('talk', 2.7333333); const reference = roots(f.bones), time = f.mixer.time, morphs = f.meshes.map(mesh => [...mesh.morphTargetInfluences]);
  f.correction.update(); const fixed = roots(f.bones);
  assert.equal(f.correction.setEnabled(false), true); assert.deepEqual(roots(f.bones), reference);
  assert.ok(f.correction.getState().penetrationAfter > .03);
  f.correction.update(.1); assert.deepEqual(roots(f.bones), reference);
  assert.equal(f.correction.setEnabled(true), true); assert.deepEqual(roots(f.bones), fixed); assert.equal(f.mixer.time, time);
  assert.deepEqual(f.meshes.map(mesh => [...mesh.morphTargetInfluences]), morphs); f.correction.dispose();
});
test('actor translation, rotation and uniform Web scale cannot change pose-derived clearance angles', real, async () => {
  const f = await fixture(); f.pose('idle', 1.25); f.correction.update(); const originalAngles = f.correction.getState().rootAngles.map(row => row.angle);
  const placement = new THREE.Group(); placement.position.set(3, -2, 7); placement.rotation.set(.3, .7, -.2); placement.scale.setScalar(1.6 / 1.437104344367981); placement.add(f.root); placement.updateMatrixWorld(true);
  f.correction.update(); const transformedAngles = f.correction.getState().rootAngles.map(row => row.angle);
  originalAngles.forEach((angle, index) => assert.ok(Math.abs(angle - transformedAngles[index]) < 1e-9)); f.correction.dispose();
});
test('foreign skirt tracks, topology edits, and non-reference skirt rotations fail closed', real, async () => {
  for (const mode of ['track', 'parent', 'rotation', 'coat-track', 'coat-parent', 'coat-rotation']) {
    const f = await fixture(); f.correction.dispose(); const bone = f.bones.get(mode.startsWith('coat-') ? '外套_0_2' : '裙_0_0'); let clips = f.clips;
    if (mode.endsWith('track')) clips = [new THREE.AnimationClip('foreign', 1, [new THREE.QuaternionKeyframeTrack(`${bone.uuid}.quaternion`, [0, 1], [0, 0, 0, 1, 0, 0, 0, 1])])];
    if (mode.endsWith('parent')) f.root.add(bone);
    if (mode.endsWith('rotation')) bone.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), .1);
    const before = poseSnapshot(f.bones), correction = createMiniSkirtClearance({ root: f.root, modelSha256: MINI_SKIRT_MODEL_SHA256, clips });
    assert.equal(correction.getState().available, false, mode); assert.equal(correction.update(), false); assert.deepEqual(poseSnapshot(f.bones), before); correction.dispose();
  }
});
test('diagnostic snapshots are detached; disposal restores source rotations and rejects later writes', real, async () => {
  const f = await fixture(); f.pose('idle', 1); const reference = roots(f.bones); f.correction.update();
  const state = f.correction.getState(); state.rootAngles[0].angle = 999; state.profiles[0].bins[0].radius = 999;
  assert.notEqual(f.correction.getState().rootAngles[0].angle, 999); assert.notEqual(f.correction.getState().profiles[0].bins[0].radius, 999);
  f.correction.dispose(); assert.deepEqual(roots(f.bones), reference); assert.equal(f.correction.update(), false); assert.equal(f.correction.setEnabled(true), false); assert.equal(f.correction.restore(), false); f.correction.dispose();
});


test('authored raw rest garment fit is unchanged, without proxy-driven permanent flare', real, async () => {
  const f = await fixture(), before = poseSnapshot(f.bones);
  assert.equal(frontPenetration(f.meshes).penetrations, 0);
  f.correction.update(); const state = f.correction.getState();
  assert.equal(state.maximumAngle, 0); assert.equal(state.contactsAfter, 0);
  assert.ok(state.rootAngles.every(row => row.angle === 0)); assert.ok(state.coatAngles.every(row => row.angle === 0));
  assert.deepEqual(poseSnapshot(f.bones), before); f.correction.dispose();
});

test('factory initialization after an animated pose uses original binds, never calibrates away actual clipping', real, async () => {
  for (const [name, time] of [['idle', 0], ['idle', 1], ['talk', 2.7333333]]) {
    const f = await fixture(); f.pose(name, time); f.correction.update();
    const expected = f.correction.getState(), fixed = roots(f.bones); f.correction.dispose();
    assert.ok(frontPenetration(f.meshes).penetrations > 0, 'An already-posed factory must see a genuinely clipped baseline');
    const late = createMiniSkirtClearance({ root: f.root, clips: f.clips, modelSha256: MINI_SKIRT_MODEL_SHA256 });
    assert.equal(late.getState().available, true); late.update();
    assert.deepEqual(late.getState().rootAngles, expected.rootAngles); assert.deepEqual(late.getState().coatAngles, expected.coatAngles);
    assert.deepEqual(roots(f.bones), fixed); assert.equal(frontPenetration(f.meshes).penetrations, 0); late.dispose();
  }
});

test('capture restores the initial idle skirt and coat after changing posture and disabling clearance', real, async () => {
  const f = await fixture();
  const manifest = JSON.parse(await readFile(new URL('../../public/assets/companions-v1/mini-cyrene/manifest.json', import.meta.url), 'utf8'));
  const animator = createCompanionAnimator(f.root, f.clips, manifest);
  f.correction.update();
  const idle = roots(f.bones), state = f.correction.getState();
  assert.ok(animator.setAction('back_hands', true));
  for (let i = 0; i < 24; i++) animator.update(1 / 60);
  f.correction.setEnabled(false);
  assert.notDeepEqual(roots(f.bones), idle);
  animator.resetForCapture();
  assert.ok(f.correction.resetForCapture());
  assert.deepEqual(f.correction.getState(), state);
  assert.deepEqual(roots(f.bones), idle);
  animator.dispose(); f.correction.dispose();
  assert.equal(f.correction.resetForCapture(), false);
});

test('rapid mixed native action transitions retain clearance and continuous bounded garment angles', real, async () => {
  const f = await fixture();
  const manifest = JSON.parse(await readFile(new URL('../../public/assets/companions-v1/mini-cyrene/manifest.json', import.meta.url), 'utf8'));
  const animator = createCompanionAnimator(f.root, f.clips, manifest);
  animator.setAutoBlink(false);
  const events = new Map([[0, 'idle'], [60, 'talk'], [72, 'back_hands'], [84, 'talk'], [240, 'back_hands'], [360, 'idle']]);
  let previous = null, maximumStep = 0;
  for (let frame = 0; frame < 480; frame++) {
    if (events.has(frame)) animator.setAction(events.get(frame));
    animator.update(1 / 60); const elapsed = animator.getState().elapsed;
    const before = poseSnapshot(f.bones); f.correction.update(1 / 60); const state = f.correction.getState();
    assert.equal(animator.getState().elapsed, elapsed); assert.ok(state.penetrationAfter < .0001);
    assert.equal(state.saturatedColumns.length, 0);
    const angles = state.rootAngles.map(row => row.angle);
    if (previous) maximumStep = Math.max(maximumStep, ...angles.map((value, i) => Math.abs(value - previous[i])));
    previous = angles;
    if (frame % 6 === 0) {
      assert.equal(frontPenetration(f.meshes).penetrations, 0, `Mixed action front penetration at frame ${frame}`);
      const after = poseSnapshot(f.bones);
      assert.equal(Object.keys(after).filter(name => !OWNED_NAMES.has(name)).length, 464);
      for (const name of Object.keys(before)) if (!OWNED_NAMES.has(name)) assert.deepEqual(after[name], before[name], `Unexpected changed bone ${name}`);
    }
  }
  assert.ok(maximumStep < Math.PI / 60, `Garment correction jumped ${maximumStep * 180 / Math.PI} degrees in one 60Hz frame`);
  animator.dispose(); f.correction.dispose();
});
